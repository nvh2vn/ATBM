import { Router } from 'express';
import { z } from 'zod';
import {
  hashPassword, verifyPassword, signAccess, issueRefresh, sha256, publicUser, authenticate,
} from '../auth.js';
import { badRequest, conflict, unauthorized, tooMany, uuid, nowIso, parse } from '../errors.js';
import { audit } from '../audit.js';

const MAX_LOGIN_FAILS = 5;
const LOCK_MINUTES = 15;

const passwordRule = z.string().min(8, 'Mật khẩu tối thiểu 8 ký tự').max(100);
const phoneRule = z.string().regex(/^[0-9+\s-]{8,15}$/, 'Số điện thoại không hợp lệ');

export default function authRoutes(db) {
  const r = Router();

  r.post('/register', (req, res) => {
    const b = parse(
      z.object({
        full_name: z.string().min(2).max(100),
        email: z.string().email().max(120),
        phone: phoneRule.optional(),
        password: passwordRule,
      }),
      req.body,
    );
    const email = b.email.toLowerCase();
    if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) throw conflict('Email đã được sử dụng');
    const id = uuid();
    db.prepare(
      `INSERT INTO users (id, full_name, email, phone, password_hash, role, active, created_at)
       VALUES (?,?,?,?,?,'customer',1,?)`,
    ).run(id, b.full_name, email, b.phone ?? null, hashPassword(b.password), nowIso());
    audit(db, { user: { id }, ip: req.ip }, 'user.register', 'user', id);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    res.status(201).json({
      user: publicUser(user),
      access_token: signAccess(user),
      refresh_token: issueRefresh(db, id),
    });
  });

  r.post('/login', (req, res) => {
    const b = parse(z.object({ email: z.string().email(), password: z.string().min(1) }), req.body);
    const email = b.email.toLowerCase();
    const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    const lockMsg = (until) =>
      `Bạn đã nhập sai quá ${MAX_LOGIN_FAILS} lần. Vui lòng thử lại sau ${Math.max(1, Math.ceil((Date.parse(until) - Date.now()) / 60000))} phút.`;

    // Đang bị khóa: không kiểm tra mật khẩu, kể cả khi nhập đúng (tính theo email, cả email không tồn tại)
    const att = db.prepare('SELECT * FROM login_attempts WHERE email = ?').get(email);
    if (att?.locked_until) {
      if (att.locked_until > nowIso()) {
        audit(db, { user: user ? { id: user.id } : null, ip: req.ip }, 'auth.login_blocked', 'user', user?.id ?? null, { email });
        throw tooMany(lockMsg(att.locked_until));
      }
      db.prepare('DELETE FROM login_attempts WHERE email = ?').run(email); // hết hạn khóa, đếm lại từ đầu
    }

    const ok = user && user.active && verifyPassword(b.password, user.password_hash);
    if (!ok) {
      audit(db, { user: user ? { id: user.id } : null, ip: req.ip }, 'auth.login_failed', 'user', user?.id ?? null, {
        email: b.email,
      });
      const fails = (att && !(att.locked_until && att.locked_until <= nowIso()) ? att.fails : 0) + 1;
      if (fails >= MAX_LOGIN_FAILS) {
        const until = new Date(Date.now() + LOCK_MINUTES * 60000).toISOString();
        db.prepare(
          'INSERT INTO login_attempts (email, fails, locked_until) VALUES (?,?,?) ON CONFLICT(email) DO UPDATE SET fails = excluded.fails, locked_until = excluded.locked_until',
        ).run(email, fails, until);
        audit(db, { user: user ? { id: user.id } : null, ip: req.ip }, 'auth.login_locked', 'user', user?.id ?? null, { email });
        throw tooMany(lockMsg(until));
      }
      db.prepare(
        'INSERT INTO login_attempts (email, fails, locked_until) VALUES (?,?,NULL) ON CONFLICT(email) DO UPDATE SET fails = excluded.fails, locked_until = NULL',
      ).run(email, fails);
      throw unauthorized(`Sai mật khẩu. Còn ${MAX_LOGIN_FAILS - fails} lần thử.`);
    }
    db.prepare('DELETE FROM login_attempts WHERE email = ?').run(email);
    audit(db, { user, ip: req.ip }, 'auth.login', 'user', user.id);
    res.json({
      user: publicUser(user),
      access_token: signAccess(user),
      refresh_token: issueRefresh(db, user.id),
    });
  });

  r.post('/refresh', (req, res) => {
    const b = parse(z.object({ refresh_token: z.string().min(10) }), req.body);
    const row = db.prepare('SELECT * FROM refresh_tokens WHERE token_hash = ?').get(sha256(b.refresh_token));
    if (!row || row.revoked || row.expires_at < nowIso()) throw unauthorized('Refresh token không hợp lệ');
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(row.user_id);
    if (!user || !user.active) throw unauthorized('Tài khoản không khả dụng');
    res.json({ access_token: signAccess(user) });
  });

  r.post('/logout', (req, res) => {
    const b = parse(z.object({ refresh_token: z.string().min(10) }), req.body);
    db.prepare('UPDATE refresh_tokens SET revoked = 1 WHERE token_hash = ?').run(sha256(b.refresh_token));
    res.json({ ok: true });
  });

  const auth = authenticate(db);

  r.get('/me', auth, (req, res) => res.json({ user: publicUser(req.user) }));

  r.patch('/me', auth, (req, res) => {
    const b = parse(
      z.object({ full_name: z.string().min(2).max(100).optional(), phone: phoneRule.optional() }),
      req.body,
    );
    db.prepare('UPDATE users SET full_name = COALESCE(?, full_name), phone = COALESCE(?, phone) WHERE id = ?').run(
      b.full_name ?? null, b.phone ?? null, req.user.id,
    );
    audit(db, req, 'user.update_profile', 'user', req.user.id);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    res.json({ user: publicUser(user) });
  });

  r.post('/change-password', auth, (req, res) => {
    const b = parse(z.object({ old_password: z.string().min(1), new_password: passwordRule }), req.body);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    if (!verifyPassword(b.old_password, user.password_hash)) throw badRequest('Mật khẩu cũ không đúng');
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(b.new_password), user.id);
    db.prepare('UPDATE refresh_tokens SET revoked = 1 WHERE user_id = ?').run(user.id);
    audit(db, req, 'auth.change_password', 'user', user.id);
    res.json({ ok: true });
  });

  return r;
}
