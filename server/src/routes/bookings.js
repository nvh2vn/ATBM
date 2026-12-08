import { Router } from 'express';
import { z } from 'zod';
import { requireRole, isStaff } from '../auth.js';
import { badRequest, conflict, forbidden, notFound, uuid, nowIso, parse } from '../errors.js';
import { audit } from '../audit.js';
import { tx } from '../db.js';
import {
  computeAmount, depositFor, CANCEL_FREE_HOURS, MIN_BOOKING_MINUTES, MAX_BOOKING_MINUTES,
} from '../pricing.js';
import {
  BOOKING_SELECT, getRules, getBookingOr404, isRoomFree, recordPayment, depositHeld, canSee,
} from '../services.js';

const iso = z.string().datetime({ offset: true });

export default function bookingRoutes(db) {
  const r = Router();
  const staff = requireRole('staff', 'manager');

  // Tạo đơn đặt phòng. Khách đặt cho chính mình; nhân viên có thể đặt hộ khách (user_id hoặc guest_name).
  r.post('/', (req, res) => {
    const b = parse(
      z.object({
        room_id: z.string().uuid(),
        start_at: iso,
        end_at: iso,
        guests: z.number().int().min(1).max(50).default(1),
        note: z.string().max(300).optional(),
        user_id: z.string().uuid().optional(),
        guest_name: z.string().min(1).max(100).optional(),
        guest_phone: z.string().max(20).optional(),
      }),
      req.body,
    );
    const start = new Date(b.start_at);
    const end = new Date(b.end_at);
    const minutes = (end - start) / 60000;
    if (minutes < MIN_BOOKING_MINUTES) throw badRequest(`Đặt tối thiểu ${MIN_BOOKING_MINUTES} phút`);
    if (minutes > MAX_BOOKING_MINUTES) throw badRequest(`Đặt tối đa ${MAX_BOOKING_MINUTES / 60} giờ`);
    if (start.getTime() < Date.now() - 60000) throw badRequest('Không thể đặt thời gian trong quá khứ');

    let ownerId = req.user.id;
    let guestName = null;
    let guestPhone = null;
    if (isStaff(req.user)) {
      ownerId = b.user_id ?? null;
      if (!ownerId) {
        if (!b.guest_name) throw badRequest('Cần user_id hoặc guest_name khi đặt hộ khách');
        guestName = b.guest_name;
        guestPhone = b.guest_phone ?? null;
      }
    }

    const startIso = start.toISOString();
    const endIso = end.toISOString();
    const booking = tx(db, () => {
      const room = db
        .prepare('SELECT r.*, rt.capacity, rt.price_per_hour FROM rooms r JOIN room_types rt ON rt.id = r.room_type_id WHERE r.id = ?')
        .get(b.room_id);
      if (!room) throw notFound('Không tìm thấy phòng');
      if (room.status === 'maintenance') throw conflict('Phòng đang bảo trì');
      if (b.guests > room.capacity) throw badRequest(`Phòng chỉ chứa tối đa ${room.capacity} người`);
      if (!isRoomFree(db, room.id, startIso, endIso)) throw conflict('Phòng đã có người đặt trong khung giờ này');
      const total = computeAmount(room.price_per_hour, start.getTime(), end.getTime(), getRules(db));
      const id = uuid();
      db.prepare(
        `INSERT INTO bookings (id, user_id, guest_name, guest_phone, room_id, start_at, end_at, guests, status,
                               total_estimate, deposit, note, created_by, created_at)
         VALUES (?,?,?,?,?,?,?,?,'pending',?,?,?,?,?)`,
      ).run(id, ownerId, guestName, guestPhone, room.id, startIso, endIso, b.guests, total, depositFor(total), b.note ?? null, req.user.id, nowIso());
      return id;
    });
    audit(db, req, 'booking.create', 'booking', booking);
    res.status(201).json({ booking: getBookingOr404(db, booking) });
  });

  r.get('/', (req, res) => {
    const q = parse(
      z.object({
        status: z.enum(['pending', 'confirmed', 'checked_in', 'completed', 'cancelled']).optional(),
        room_id: z.string().uuid().optional(),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        limit: z.coerce.number().int().min(1).max(200).default(100),
      }),
      req.query,
    );
    const where = [];
    const args = [];
    if (req.user.role === 'customer') {
      where.push('b.user_id = ?');
      args.push(req.user.id);
    }
    if (q.status) { where.push('b.status = ?'); args.push(q.status); }
    if (q.room_id) { where.push('b.room_id = ?'); args.push(q.room_id); }
    if (q.date) {
      // ngày theo giờ VN (UTC+7)
      const from = new Date(`${q.date}T00:00:00+07:00`).toISOString();
      const to = new Date(new Date(`${q.date}T00:00:00+07:00`).getTime() + 86400000).toISOString();
      where.push('b.start_at >= ? AND b.start_at < ?');
      args.push(from, to);
    }
    const sql = `${BOOKING_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY b.start_at DESC LIMIT ?`;
    res.json({ bookings: db.prepare(sql).all(...args, q.limit) });
  });

  r.get('/:id', (req, res) => {
    const b = getBookingOr404(db, req.params.id);
    if (!canSee(req.user, b)) throw notFound('Không tìm thấy đơn đặt phòng'); // không lộ sự tồn tại
    const payments = db.prepare('SELECT id, kind, amount, method, status, ref, created_at FROM payments WHERE booking_id = ? ORDER BY created_at').all(b.id);
    res.json({ booking: b, payments });
  });

  // Thanh toán tiền cọc. Khách dùng cổng sandbox; nhân viên có thể thu tiền mặt/chuyển khoản.
  r.post('/:id/pay-deposit', (req, res) => {
    const body = parse(z.object({ method: z.enum(['sandbox', 'cash', 'transfer']).default('sandbox') }), req.body ?? {});
    if (!isStaff(req.user) && body.method !== 'sandbox') throw forbidden('Khách chỉ thanh toán qua cổng online');
    const b = getBookingOr404(db, req.params.id);
    if (!canSee(req.user, b)) throw notFound('Không tìm thấy đơn đặt phòng');
    if (b.status !== 'pending') throw conflict('Đơn không ở trạng thái chờ thanh toán cọc');
    const paymentId = tx(db, () => {
      if (!isRoomFree(db, b.room_id, b.start_at, b.end_at, b.id)) {
        db.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").run(b.id);
        throw conflict('Phòng đã được giữ bởi đơn khác, vui lòng đặt lại');
      }
      const pid = recordPayment(db, {
        booking_id: b.id, user_id: b.user_id, kind: 'deposit', amount: b.deposit, method: body.method, created_by: req.user.id,
      });
      db.prepare("UPDATE bookings SET status = 'confirmed' WHERE id = ?").run(b.id);
      return pid;
    });
    audit(db, req, 'payment.deposit', 'booking', b.id, { amount: b.deposit, method: body.method });
    res.json({ booking: getBookingOr404(db, b.id), payment_id: paymentId });
  });

  // Hủy đơn. Hủy trước giờ bắt đầu ≥ 2 giờ được hoàn cọc; quản lý có thể ép hoàn.
  r.post('/:id/cancel', (req, res) => {
    const body = parse(z.object({ force_refund: z.boolean().default(false) }), req.body ?? {});
    const b = getBookingOr404(db, req.params.id);
    if (!canSee(req.user, b)) throw notFound('Không tìm thấy đơn đặt phòng');
    if (!['pending', 'confirmed'].includes(b.status)) throw conflict('Chỉ hủy được đơn đang chờ hoặc đã xác nhận');
    const hoursLeft = (Date.parse(b.start_at) - Date.now()) / 3600000;
    const eligible = hoursLeft >= CANCEL_FREE_HOURS || (req.user.role === 'manager' && body.force_refund);
    const held = depositHeld(db, b.id);
    let refunded = 0;
    tx(db, () => {
      db.prepare("UPDATE bookings SET status = 'cancelled' WHERE id = ?").run(b.id);
      if (held > 0 && eligible) {
        recordPayment(db, { booking_id: b.id, user_id: b.user_id, kind: 'refund', amount: held, method: 'sandbox', created_by: req.user.id });
        refunded = held;
      }
    });
    audit(db, req, 'booking.cancel', 'booking', b.id, { refunded, deposit_held: held });
    res.json({ booking: getBookingOr404(db, b.id), refunded });
  });

  return r;
}
