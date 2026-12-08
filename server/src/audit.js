import { uuid, nowIso } from './errors.js';

/** Ghi nhật ký thao tác. Không bao giờ đưa mật khẩu/token/PIN vào `detail`. */
export function audit(db, req, action, entity = null, entityId = null, detail = null) {
  db.prepare(
    `INSERT INTO audit_logs (id, user_id, action, entity, entity_id, detail, ip, created_at)
     VALUES (?,?,?,?,?,?,?,?)`,
  ).run(
    uuid(),
    req?.user?.id ?? null,
    action,
    entity,
    entityId,
    detail ? JSON.stringify(detail) : null,
    req?.ip ?? null,
    nowIso(),
  );
}
