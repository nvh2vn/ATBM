import { Router } from 'express';
import { z } from 'zod';
import { badRequest, conflict, notFound, uuid, nowIso, parse } from '../errors.js';
import { audit } from '../audit.js';
import { tx } from '../db.js';
import { computeAmount, MIN_BILL_MINUTES, MIN_BOOKING_MINUTES, MAX_BOOKING_MINUTES } from '../pricing.js';
import { getRules, getBookingOr404, isRoomFree, recordPayment, depositHeld } from '../services.js';

// Nghiệp vụ vận hành phòng. Mount kèm requireRole('staff','manager') ở app.js.
export default function stayRoutes(db) {
  const r = Router();

  const getStay = (id) => {
    const s = db
      .prepare(
        `SELECT s.*, r.code AS room_code, rt.name AS room_type, rt.price_per_hour, b.end_at, b.start_at, b.guests,
                COALESCE(u.full_name, b.guest_name) AS customer_name
         FROM stays s JOIN rooms r ON r.id = s.room_id JOIN room_types rt ON rt.id = r.room_type_id
         JOIN bookings b ON b.id = s.booking_id LEFT JOIN users u ON u.id = b.user_id WHERE s.id = ?`,
      )
      .get(id);
    if (!s) throw notFound('Không tìm thấy phiên hát');
    return s;
  };

  r.get('/', (req, res) => {
    const status = req.query.status === 'completed' ? 'completed' : 'active';
    const rows = db
      .prepare(
        `SELECT s.id, s.booking_id, s.status, s.checkin_at, s.checkout_at, s.total_amount, s.amount_due, s.refund_due, s.paid,
                r.code AS room_code, b.end_at, COALESCE(u.full_name, b.guest_name) AS customer_name
         FROM stays s JOIN rooms r ON r.id = s.room_id JOIN bookings b ON b.id = s.booking_id
         LEFT JOIN users u ON u.id = b.user_id WHERE s.status = ? ORDER BY s.checkin_at DESC LIMIT 100`,
      )
      .all(status);
    res.json({ stays: rows });
  });

  r.get('/:id', (req, res) => res.json({ stay: getStay(req.params.id) }));

  // Check-in cho đơn đã đặt (cho phép sớm tối đa 30 phút)
  r.post('/check-in/:bookingId', (req, res) => {
    const b = getBookingOr404(db, req.params.bookingId);
    if (b.status !== 'confirmed') throw conflict('Đơn chưa được xác nhận (cần thanh toán cọc)');
    if (Date.now() < Date.parse(b.start_at) - 30 * 60000) throw conflict('Chưa đến giờ check-in (sớm nhất 30 phút)');
    if (Date.now() > Date.parse(b.end_at)) throw conflict('Đơn đã quá giờ');
    const stayId = tx(db, () => {
      const room = db.prepare('SELECT * FROM rooms WHERE id = ?').get(b.room_id);
      if (room.status !== 'available') throw conflict(`Phòng hiện ${room.status}, chưa thể check-in`);
      const id = uuid();
      db.prepare("INSERT INTO stays (id, booking_id, room_id, staff_id, checkin_at, status) VALUES (?,?,?,?,?,'active')").run(
        id, b.id, b.room_id, req.user.id, nowIso(),
      );
      db.prepare("UPDATE bookings SET status = 'checked_in' WHERE id = ?").run(b.id);
      db.prepare("UPDATE rooms SET status = 'occupied' WHERE id = ?").run(b.room_id);
      return id;
    });
    audit(db, req, 'stay.check_in', 'stay', stayId, { booking_id: b.id });
    res.status(201).json({ stay: getStay(stayId) });
  });

  // Khách vãng lai: mở phòng ngay
  r.post('/walk-in', (req, res) => {
    const body = parse(
      z.object({
        room_id: z.string().uuid(),
        planned_minutes: z.number().int().min(MIN_BOOKING_MINUTES).max(MAX_BOOKING_MINUTES).default(60),
        guest_name: z.string().min(1).max(100),
        guest_phone: z.string().max(20).optional(),
        guests: z.number().int().min(1).max(50).default(1),
      }),
      req.body,
    );
    const now = new Date();
    const end = new Date(now.getTime() + body.planned_minutes * 60000);
    const stayId = tx(db, () => {
      const room = db
        .prepare('SELECT r.*, rt.capacity, rt.price_per_hour FROM rooms r JOIN room_types rt ON rt.id = r.room_type_id WHERE r.id = ?')
        .get(body.room_id);
      if (!room) throw notFound('Không tìm thấy phòng');
      if (room.status !== 'available') throw conflict(`Phòng hiện ${room.status}`);
      if (body.guests > room.capacity) throw badRequest(`Phòng chỉ chứa tối đa ${room.capacity} người`);
      if (!isRoomFree(db, room.id, now.toISOString(), end.toISOString())) throw conflict('Phòng đã có đơn đặt sắp tới trùng giờ');
      const total = computeAmount(room.price_per_hour, now.getTime(), end.getTime(), getRules(db));
      const bid = uuid();
      db.prepare(
        `INSERT INTO bookings (id, user_id, guest_name, guest_phone, room_id, start_at, end_at, guests, status,
                               total_estimate, deposit, created_by, created_at)
         VALUES (?,?,?,?,?,?,?,?,'checked_in',?,0,?,?)`,
      ).run(bid, null, body.guest_name, body.guest_phone ?? null, room.id, now.toISOString(), end.toISOString(), body.guests, total, req.user.id, nowIso());
      const id = uuid();
      db.prepare("INSERT INTO stays (id, booking_id, room_id, staff_id, checkin_at, status) VALUES (?,?,?,?,?,'active')").run(
        id, bid, room.id, req.user.id, now.toISOString(),
      );
      db.prepare("UPDATE rooms SET status = 'occupied' WHERE id = ?").run(room.id);
      return id;
    });
    audit(db, req, 'stay.walk_in', 'stay', stayId);
    res.status(201).json({ stay: getStay(stayId) });
  });

  r.post('/:id/extend', (req, res) => {
    const body = parse(z.object({ minutes: z.number().int().min(15).max(240) }), req.body);
    const s = getStay(req.params.id);
    if (s.status !== 'active') throw conflict('Phiên hát đã kết thúc');
    const newEnd = new Date(Date.parse(s.end_at) + body.minutes * 60000).toISOString();
    tx(db, () => {
      if (!isRoomFree(db, s.room_id, s.end_at, newEnd, s.booking_id)) throw conflict('Phòng đã có đơn đặt ngay sau, không thể gia hạn');
      db.prepare('UPDATE bookings SET end_at = ? WHERE id = ?').run(newEnd, s.booking_id);
    });
    audit(db, req, 'stay.extend', 'stay', s.id, { minutes: body.minutes });
    res.json({ stay: getStay(s.id) });
  });

  // Đổi phòng giữa phiên. Tiền tính theo đơn giá của phòng tại thời điểm check-out.
  r.post('/:id/change-room', (req, res) => {
    const body = parse(z.object({ room_id: z.string().uuid() }), req.body);
    const s = getStay(req.params.id);
    if (s.status !== 'active') throw conflict('Phiên hát đã kết thúc');
    if (body.room_id === s.room_id) throw badRequest('Đã ở phòng này');
    tx(db, () => {
      const room = db.prepare('SELECT r.*, rt.capacity FROM rooms r JOIN room_types rt ON rt.id = r.room_type_id WHERE r.id = ?').get(body.room_id);
      if (!room) throw notFound('Không tìm thấy phòng');
      if (room.status !== 'available') throw conflict(`Phòng mới hiện ${room.status}`);
      if (s.guests > room.capacity) throw badRequest(`Phòng mới chỉ chứa tối đa ${room.capacity} người`);
      if (!isRoomFree(db, room.id, nowIso(), s.end_at, s.booking_id)) throw conflict('Phòng mới đã có đơn đặt trùng giờ');
      db.prepare("UPDATE rooms SET status = 'cleaning' WHERE id = ?").run(s.room_id);
      db.prepare("UPDATE rooms SET status = 'occupied' WHERE id = ?").run(room.id);
      db.prepare('UPDATE stays SET room_id = ? WHERE id = ?').run(room.id, s.id);
      db.prepare('UPDATE bookings SET room_id = ? WHERE id = ?').run(room.id, s.booking_id);
    });
    audit(db, req, 'stay.change_room', 'stay', s.id, { from: s.room_id, to: body.room_id });
    res.json({ stay: getStay(s.id) });
  });

  // Check-out: tính tiền theo thời gian thực tế, trừ cọc
  r.post('/:id/check-out', (req, res) => {
    const s = getStay(req.params.id);
    if (s.status !== 'active') throw conflict('Phiên hát đã kết thúc');
    const rules = getRules(db);
    const out = new Date();
    const billedEnd = Math.max(out.getTime(), Date.parse(s.checkin_at) + MIN_BILL_MINUTES * 60000);
    const total = computeAmount(s.price_per_hour, Date.parse(s.checkin_at), billedEnd, rules);
    const held = depositHeld(db, s.booking_id);
    const due = Math.max(total - held, 0);
    const refund = Math.max(held - total, 0);
    tx(db, () => {
      db.prepare(
        `UPDATE stays SET status = 'completed', checkout_at = ?, total_amount = ?, deposit_paid = ?,
           amount_due = ?, refund_due = ?, paid = ? WHERE id = ?`,
      ).run(out.toISOString(), total, held, due, refund, due === 0 && refund === 0 ? 1 : 0, s.id);
      db.prepare("UPDATE bookings SET status = 'completed' WHERE id = ?").run(s.booking_id);
      db.prepare("UPDATE rooms SET status = 'cleaning' WHERE id = ?").run(s.room_id);
    });
    audit(db, req, 'stay.check_out', 'stay', s.id, { total, deposit_held: held, due, refund });
    res.json({ stay: getStay(s.id) });
  });

  // Thu tiền cuối (và hoàn cọc dư nếu có)
  r.post('/:id/pay', (req, res) => {
    const body = parse(z.object({ method: z.enum(['cash', 'transfer', 'sandbox']).default('cash') }), req.body ?? {});
    const s = getStay(req.params.id);
    if (s.status !== 'completed') throw conflict('Cần check-out trước khi thanh toán');
    if (s.paid) throw conflict('Phiên này đã thanh toán');
    const booking = getBookingOr404(db, s.booking_id);
    tx(db, () => {
      if (s.amount_due > 0) {
        recordPayment(db, {
          booking_id: s.booking_id, stay_id: s.id, user_id: booking.user_id, kind: 'final',
          amount: s.amount_due, method: body.method, created_by: req.user.id,
        });
      }
      if (s.refund_due > 0) {
        recordPayment(db, {
          booking_id: s.booking_id, stay_id: s.id, user_id: booking.user_id, kind: 'refund',
          amount: s.refund_due, method: body.method, created_by: req.user.id,
        });
      }
      db.prepare('UPDATE stays SET paid = 1 WHERE id = ?').run(s.id);
    });
    audit(db, req, 'stay.pay', 'stay', s.id, { amount_due: s.amount_due, refund_due: s.refund_due, method: body.method });
    res.json({ stay: getStay(s.id) });
  });

  return r;
}
