import { Router } from 'express';
import { z } from 'zod';
import { requireRole } from '../auth.js';
import { conflict, notFound, parse } from '../errors.js';
import { audit } from '../audit.js';
import { recordPayment } from '../services.js';

export default function paymentRoutes(db) {
  const r = Router();

  // Khách chỉ thấy giao dịch của mình; nhân viên/quản lý thấy tất cả.
  r.get('/', (req, res) => {
    const q = parse(z.object({ limit: z.coerce.number().int().min(1).max(200).default(100) }), req.query);
    const sql = `SELECT p.id, p.booking_id, p.stay_id, p.kind, p.amount, p.method, p.status, p.ref, p.created_at
                 FROM payments p ${req.user.role === 'customer' ? 'WHERE p.user_id = ?' : ''}
                 ORDER BY p.created_at DESC LIMIT ?`;
    const rows = req.user.role === 'customer' ? db.prepare(sql).all(req.user.id, q.limit) : db.prepare(sql).all(q.limit);
    res.json({ payments: rows });
  });

  // Hoàn tiền thủ công: chỉ quản lý
  r.post('/:id/refund', requireRole('manager'), (req, res) => {
    const body = parse(z.object({ reason: z.string().min(3).max(200) }), req.body);
    const p = db.prepare('SELECT * FROM payments WHERE id = ?').get(req.params.id);
    if (!p) throw notFound('Không tìm thấy giao dịch');
    if (p.kind === 'refund') throw conflict('Không thể hoàn một giao dịch hoàn tiền');
    const already = db.prepare("SELECT 1 FROM payments WHERE kind = 'refund' AND ref = ?").get(`RF-${p.ref}`);
    if (already) throw conflict('Giao dịch này đã được hoàn');
    const id = recordPayment(db, {
      booking_id: p.booking_id, stay_id: p.stay_id, user_id: p.user_id, kind: 'refund',
      amount: p.amount, method: p.method, ref: `RF-${p.ref}`, created_by: req.user.id,
    });
    audit(db, req, 'payment.refund', 'payment', p.id, { amount: p.amount, reason: body.reason });
    res.status(201).json({ refund_id: id });
  });

  return r;
}
