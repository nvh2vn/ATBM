import { fileURLToPath } from 'node:url';
import { openDb } from './db.js';
import { hashPassword } from './auth.js';
import { uuid, nowIso } from './errors.js';

// Tài khoản DEMO dùng cho môi trường phát triển/test. Không dùng ở môi trường thật.
export const DEMO = {
  manager: { email: 'manager@musicbox.test', password: 'Manager@123' },
  staff: { email: 'staff1@musicbox.test', password: 'Staff@1234' },
  customer: { email: 'khach@musicbox.test', password: 'Khach@1234' },
};

export function seed(db) {
  if (db.prepare('SELECT COUNT(*) AS n FROM users').get().n > 0) return false;

  const addUser = (full_name, email, phone, password, role) =>
    db
      .prepare('INSERT INTO users (id, full_name, email, phone, password_hash, role, active, created_at) VALUES (?,?,?,?,?,?,1,?)')
      .run(uuid(), full_name, email, phone, hashPassword(password), role, nowIso());

  addUser('Nguyễn Quản Lý', DEMO.manager.email, '0900000001', DEMO.manager.password, 'manager');
  addUser('Trần Nhân Viên', DEMO.staff.email, '0900000002', DEMO.staff.password, 'staff');
  addUser('Lê Khách Hàng', DEMO.customer.email, '0900000003', DEMO.customer.password, 'customer');

  const types = [
    ['Mini', 4, 120000, ['M01', 'M02', 'M03']],
    ['Standard', 8, 180000, ['S01', 'S02', 'S03']],
    ['VIP', 15, 300000, ['V01', 'V02']],
  ];
  for (const [name, cap, price, codes] of types) {
    const tid = uuid();
    db.prepare('INSERT INTO room_types (id, name, capacity, price_per_hour) VALUES (?,?,?,?)').run(tid, name, cap, price);
    for (const code of codes) {
      db.prepare("INSERT INTO rooms (id, code, room_type_id, status) VALUES (?,?,?,'available')").run(uuid(), code, tid);
    }
  }

  const rule = (name, s, e, m, w) =>
    db.prepare('INSERT INTO price_rules (id, name, start_hour, end_hour, multiplier, weekend_only) VALUES (?,?,?,?,?,?)').run(uuid(), name, s, e, m, w);
  rule('Giờ cao điểm tối', 18, 24, 1.25, 0);
  rule('Cuối tuần', 0, 24, 1.15, 1);
  return true;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const db = openDb();
  console.log(seed(db) ? 'Đã tạo dữ liệu mẫu.' : 'DB đã có dữ liệu, bỏ qua.');
  console.log('Tài khoản demo:', JSON.stringify(DEMO, null, 2));
}
