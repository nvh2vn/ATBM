import { uuid, nowIso, notFound } from './errors.js';
import { PENDING_HOLD_MINUTES } from './pricing.js';

export const BOOKING_SELECT = `
  SELECT b.*, r.code AS room_code, rt.name AS room_type, rt.price_per_hour,
         u.full_name AS customer_name, u.phone AS customer_phone
  FROM bookings b
  JOIN rooms r ON r.id = b.room_id
  JOIN room_types rt ON rt.id = r.room_type_id
  LEFT JOIN users u ON u.id = b.user_id`;

export function getRules(db) {
  return db.prepare('SELECT * FROM price_rules').all();
}

export function getBookingOr404(db, id) {
  const b = db.prepare(`${BOOKING_SELECT} WHERE b.id = ?`).get(id);
  if (!b) throw notFound('Không tìm thấy đơn đặt phòng');
  return b;
}

/** Phòng có trống trong [startIso, endIso) không? (bỏ qua đơn excludeId). */
export function isRoomFree(db, roomId, startIso, endIso, excludeId = null) {
  const holdCutoff = new Date(Date.now() - PENDING_HOLD_MINUTES * 60000).toISOString();
  const hit = db
    .prepare(
      `SELECT 1 FROM bookings
       WHERE room_id = ? AND id IS NOT ?
         AND start_at < ? AND end_at > ?
         AND (status IN ('confirmed','checked_in') OR (status = 'pending' AND created_at > ?))
       LIMIT 1`,
    )
    .get(roomId, excludeId, endIso, startIso, holdCutoff);
  return !hit;
}

export function recordPayment(db, p) {
  const id = uuid();
  db.prepare(
    `INSERT INTO payments (id, booking_id, stay_id, user_id, kind, amount, method, status, ref, created_by, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
  ).run(
    id,
    p.booking_id ?? null,
    p.stay_id ?? null,
    p.user_id ?? null,
    p.kind,
    p.amount,
    p.method,
    'paid',
    p.ref ?? `${p.method === 'sandbox' ? 'SBX' : 'PAY'}-${uuid().slice(0, 8).toUpperCase()}`,
    p.created_by ?? null,
    nowIso(),
  );
  return id;
}

/** Tiền cọc đã nhận và còn giữ (đã trừ hoàn) của một đơn. */
export function depositHeld(db, bookingId) {
  const r = db
    .prepare(
      `SELECT COALESCE(SUM(CASE kind WHEN 'deposit' THEN amount WHEN 'refund' THEN -amount ELSE 0 END), 0) AS held
       FROM payments WHERE booking_id = ? AND stay_id IS NULL`,
    )
    .get(bookingId);
  return r.held;
}

export function canSee(user, booking) {
  return user.role !== 'customer' || booking.user_id === user.id;
}
