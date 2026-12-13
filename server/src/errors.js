import { randomUUID } from 'node:crypto';

export class HttpError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export const badRequest = (m, d) => new HttpError(400, m, d);
export const unauthorized = (m = 'Chưa đăng nhập') => new HttpError(401, m);
export const forbidden = (m = 'Không đủ quyền') => new HttpError(403, m);
export const notFound = (m = 'Không tìm thấy') => new HttpError(404, m);
export const conflict = (m) => new HttpError(409, m);
export const tooMany = (m) => new HttpError(429, m);

export const uuid = () => randomUUID();
export const nowIso = () => new Date().toISOString();

/** Parse dữ liệu bằng zod, lỗi thì trả 400. */
export function parse(schema, data) {
  const r = schema.safeParse(data);
  if (!r.success) {
    throw badRequest(
      'Dữ liệu không hợp lệ',
      r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    );
  }
  return r.data;
}
