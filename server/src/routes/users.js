import { Router } from 'express';
import { z } from 'zod';
import { hashPassword, publicUser } from '../auth.js';
import { badRequest, conflict, notFound, uuid, nowIso, parse } from '../errors.js';
import { audit } from '../audit.js';

// Chỉ quản lý được dùng các route này (mount kèm requireRole('manager') ở app.js).
export default function userRoutes(db) {
  const r = Router();

  r.get('/', (req, res) => {
    const role = req.query.role;
    const rows = role
      ? db.prepare('SELECT * FROM users WHERE role = ? ORDER BY created_at DESC').all(String(role))
      : db.prepare('SELECT * FROM users ORDER BY created_at DESC').all();
    res.json({ users: rows.map((u) => ({ ...publicUser(u), active: !!u.active, created_at: u.created_at })) });
  });

  r.post('/', (req, res) => {
    const b = parse(
      z.object({
        full_name: z.string().min(2).max(100),
        email: z.string().email(),
        phone: z.string().max(20).optional(),
        password: z.string().min(8).max(100),
        role: z.enum(['staff', 'manager']),
      }),
      req.body,
    );
    const email = b.email.toLowerCase();
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) throw conflict('Email đã được sử dụng');
    const id = uuid();
    db.prepare(
      `INSERT INTO users (id, full_name, email, phone, password_hash, role, active, created_at)
       VALUES (?,?,?,?,?,?,1,?)`,
    ).run(id, b.full_name, email, b.phone ?? null, hashPassword(b.password), b.role, nowIso());
    audit(db, req, 'user.create', 'user', id, { role: b.role, email });
    res.status(201).json({ id });
  });

  r.patch('/:id', (req, res) => {
    const b = parse(
      z.object({
        full_name: z.string().min(2).max(100).optional(),
        phone: z.string().max(20).optional(),
        role: z.enum(['customer', 'staff', 'manager']).optional(),
        active: z.boolean().optional(),
      }),
      req.body,
    );
    const target = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
    if (!target) throw notFound('Không tìm thấy người dùng');
    if (target.id === req.user.id && (b.role !== undefined || b.active === false)) {
      throw badRequest('Không thể đổi vai trò hoặc khóa chính mình');
    }
    db.prepare(
      `UPDATE users SET full_name = COALESCE(?, full_name), phone = COALESCE(?, phone),
         role = COALESCE(?, role), active = COALESCE(?, active) WHERE id = ?`,
    ).run(b.full_name ?? null, b.phone ?? null, b.role ?? null, b.active === undefined ? null : +b.active, target.id);
    if (b.active === false || (b.role && b.role !== target.role)) {
      db.prepare('UPDATE refresh_tokens SET revoked = 1 WHERE user_id = ?').run(target.id);
    }
    audit(db, req, 'user.update', 'user', target.id, { before: { role: target.role, active: !!target.active }, change: b });
    res.json({ ok: true });
  });

  return r;
}
