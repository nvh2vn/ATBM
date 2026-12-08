import { Router } from 'express';
import { z } from 'zod';
import { requireRole } from '../auth.js';
import { badRequest, conflict, notFound, uuid, nowIso, parse } from '../errors.js';
import { audit } from '../audit.js';

const iso = z.string().datetime({ offset: true });

// Mount kèm requireRole('staff','manager') ở app.js.
export default function shiftRoutes(db) {
  const r = Router();
  const manager = requireRole('manager');

  const collected = (userId, fromIso, toIso) =>
    db
      .prepare(
        `SELECT COALESCE(SUM(CASE kind WHEN 'refund' THEN -amount ELSE amount END), 0) AS total,
                COUNT(*) AS count
         FROM payments WHERE created_by = ? AND created_at >= ? AND created_at <= ?`,
      )
      .get(userId, fromIso, toIso);

  // Quản lý xếp ca
  r.post('/', manager, (req, res) => {
    const b = parse(z.object({ user_id: z.string().uuid(), start_at: iso, end_at: iso, note: z.string().max(200).optional() }), req.body);
    if (Date.parse(b.end_at) <= Date.parse(b.start_at)) throw badRequest('Giờ kết thúc phải sau giờ bắt đầu');
    const u = db.prepare("SELECT role FROM users WHERE id = ? AND active = 1").get(b.user_id);
    if (!u || u.role === 'customer') throw badRequest('Chỉ xếp ca cho nhân viên/quản lý');
    const id = uuid();
    db.prepare("INSERT INTO shifts (id, user_id, start_at, end_at, status, note) VALUES (?,?,?,?,'scheduled',?)").run(
      id, b.user_id, new Date(b.start_at).toISOString(), new Date(b.end_at).toISOString(), b.note ?? null,
    );
    audit(db, req, 'shift.schedule', 'shift', id, b);
    res.status(201).json({ id });
  });

  r.get('/', (req, res) => {
    const base = `SELECT s.*, u.full_name FROM shifts s JOIN users u ON u.id = s.user_id`;
    const rows =
      req.user.role === 'manager'
        ? db.prepare(`${base} ORDER BY s.start_at DESC LIMIT 200`).all()
        : db.prepare(`${base} WHERE s.user_id = ? ORDER BY s.start_at DESC LIMIT 50`).all(req.user.id);
    res.json({ shifts: rows });
  });

  r.delete('/:id', manager, (req, res) => {
    const s = db.prepare('SELECT * FROM shifts WHERE id = ?').get(req.params.id);
    if (!s) throw notFound('Không tìm thấy ca');
    if (s.status !== 'scheduled') throw conflict('Chỉ xóa được ca chưa bắt đầu');
    db.prepare('DELETE FROM shifts WHERE id = ?').run(s.id);
    audit(db, req, 'shift.delete', 'shift', s.id);
    res.json({ ok: true });
  });

  // Nhân viên mở ca: dùng ca đã xếp hôm nay, nếu không có thì tạo ca đột xuất
  r.post('/open', (req, res) => {
    if (db.prepare("SELECT 1 FROM shifts WHERE user_id = ? AND status = 'open'").get(req.user.id)) {
      throw conflict('Bạn đang có ca mở');
    }
    const now = nowIso();
    const dayAhead = new Date(Date.now() + 12 * 3600000).toISOString();
    const dayBack = new Date(Date.now() - 12 * 3600000).toISOString();
    const planned = db
      .prepare("SELECT * FROM shifts WHERE user_id = ? AND status = 'scheduled' AND start_at <= ? AND end_at >= ? ORDER BY start_at LIMIT 1")
      .get(req.user.id, dayAhead, dayBack);
    let id;
    if (planned) {
      id = planned.id;
      db.prepare("UPDATE shifts SET status = 'open', opened_at = ? WHERE id = ?").run(now, id);
    } else {
      id = uuid();
      db.prepare("INSERT INTO shifts (id, user_id, start_at, end_at, opened_at, status, note) VALUES (?,?,?,?,?,'open','Ca đột xuất')").run(
        id, req.user.id, now, new Date(Date.now() + 8 * 3600000).toISOString(), now,
      );
    }
    audit(db, req, 'shift.open', 'shift', id);
    res.status(201).json({ shift: db.prepare('SELECT * FROM shifts WHERE id = ?').get(id) });
  });

  r.post('/close', (req, res) => {
    const body = parse(z.object({ cash_counted: z.number().int().min(0).optional(), note: z.string().max(200).optional() }), req.body ?? {});
    const s = db.prepare("SELECT * FROM shifts WHERE user_id = ? AND status = 'open'").get(req.user.id);
    if (!s) throw conflict('Bạn chưa mở ca');
    const closed = nowIso();
    db.prepare("UPDATE shifts SET status = 'closed', closed_at = ?, note = COALESCE(?, note) WHERE id = ?").run(closed, body.note ?? null, s.id);
    const sum = collected(req.user.id, s.opened_at, closed);
    audit(db, req, 'shift.close', 'shift', s.id, { collected: sum.total, cash_counted: body.cash_counted ?? null });
    res.json({
      shift: db.prepare('SELECT * FROM shifts WHERE id = ?').get(s.id),
      summary: { collected_total: sum.total, transactions: sum.count, cash_counted: body.cash_counted ?? null },
    });
  });

  return r;
}
