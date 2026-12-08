import { Router } from 'express';
import { z } from 'zod';
import { parse } from '../errors.js';

// Mount kèm requireRole('manager') ở app.js. Chỉ đọc: không có API sửa/xóa log.
export default function auditRoutes(db) {
  const r = Router();
  r.get('/', (req, res) => {
    const q = parse(
      z.object({
        action: z.string().max(60).optional(),
        user_id: z.string().uuid().optional(),
        limit: z.coerce.number().int().min(1).max(500).default(100),
      }),
      req.query,
    );
    const where = [];
    const args = [];
    if (q.action) { where.push('a.action = ?'); args.push(q.action); }
    if (q.user_id) { where.push('a.user_id = ?'); args.push(q.user_id); }
    const rows = db
      .prepare(
        `SELECT a.*, u.full_name FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
         ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY a.created_at DESC LIMIT ?`,
      )
      .all(...args, q.limit);
    res.json({ logs: rows.map((x) => ({ ...x, detail: x.detail ? JSON.parse(x.detail) : null })) });
  });
  return r;
}
