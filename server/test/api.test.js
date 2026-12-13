import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { seed, DEMO } from '../src/seed.js';
import { computeAmount } from '../src/pricing.js';

let server, base, db;
const tok = {};

async function api(method, path, { token, body } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { /* không có body */ }
  return { status: res.status, body: json };
}

const login = async (c) => (await api('POST', '/auth/login', { body: c })).body.access_token;
const inMinutes = (m) => new Date(Date.now() + m * 60000).toISOString();

before(async () => {
  db = openDb(':memory:');
  seed(db);
  server = createApp(db).listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
  tok.manager = await login(DEMO.manager);
  tok.staff = await login(DEMO.staff);
  tok.customer = await login(DEMO.customer);
});
after(() => server.close());

test('đăng nhập sai bị từ chối, không có token bị 401', async () => {
  assert.equal((await api('POST', '/auth/login', { body: { email: DEMO.staff.email, password: 'sai-mat-khau' } })).status, 401);
  assert.equal((await api('GET', '/rooms')).status, 401);
  assert.equal((await api('GET', '/rooms', { token: 'abc.def.ghi' })).status, 401);
});

test('sai mật khẩu 5 lần thì bị khóa 15 phút, kể cả khi nhập đúng', async () => {
  const email = DEMO.customer.email;
  const bad = { email, password: 'sai-mat-khau' };
  for (let i = 1; i <= 4; i++) {
    const r = await api('POST', '/auth/login', { body: bad });
    assert.equal(r.status, 401);
    assert.match(r.body.error, new RegExp(`Còn ${5 - i} lần`));
  }
  const fifth = await api('POST', '/auth/login', { body: bad });
  assert.equal(fifth.status, 429);
  assert.match(fifth.body.error, /15 phút/);
  assert.equal((await api('POST', '/auth/login', { body: DEMO.customer })).status, 429); // đúng mật khẩu vẫn bị chặn
  // hết thời gian khóa thì đăng nhập lại được và bộ đếm được xóa
  db.prepare('UPDATE login_attempts SET locked_until = ? WHERE email = ?').run(new Date(Date.now() - 1000).toISOString(), email);
  assert.equal((await api('POST', '/auth/login', { body: DEMO.customer })).status, 200);
  assert.equal(db.prepare('SELECT 1 FROM login_attempts WHERE email = ?').get(email), undefined);
});

test('đăng ký khách mới, trùng email bị 409, mật khẩu yếu bị 400', async () => {
  const u = { full_name: 'Khách Mới', email: 'moi@musicbox.test', password: 'Matkhau123' };
  const r = await api('POST', '/auth/register', { body: u });
  assert.equal(r.status, 201);
  assert.equal(r.body.user.role, 'customer');
  assert.ok(!('password_hash' in r.body.user));
  assert.equal((await api('POST', '/auth/register', { body: u })).status, 409);
  assert.equal((await api('POST', '/auth/register', { body: { ...u, email: 'x@y.test', password: '123' } })).status, 400);
});

test('refresh token đổi được access token mới, logout thu hồi', async () => {
  const l = await api('POST', '/auth/login', { body: DEMO.customer });
  const ref = await api('POST', '/auth/refresh', { body: { refresh_token: l.body.refresh_token } });
  assert.equal(ref.status, 200);
  assert.equal((await api('GET', '/auth/me', { token: ref.body.access_token })).status, 200);
  await api('POST', '/auth/logout', { body: { refresh_token: l.body.refresh_token } });
  assert.equal((await api('POST', '/auth/refresh', { body: { refresh_token: l.body.refresh_token } })).status, 401);
});

test('phân quyền: khách không vào được khu nhân viên/quản lý', async () => {
  assert.equal((await api('GET', '/reports/summary', { token: tok.customer })).status, 403);
  assert.equal((await api('GET', '/users', { token: tok.staff })).status, 403);
  assert.equal((await api('GET', '/stays', { token: tok.customer })).status, 403);
  assert.equal((await api('GET', '/audit', { token: tok.staff })).status, 403);
  assert.equal((await api('GET', '/reports/summary', { token: tok.manager })).status, 200);
});

test('tính tiền: giờ cao điểm và cuối tuần cao hơn giờ thường', () => {
  const rules = [
    { start_hour: 18, end_hour: 24, multiplier: 1.25, weekend_only: 0 },
    { start_hour: 0, end_hour: 24, multiplier: 1.15, weekend_only: 1 },
  ];
  // Thứ Tư 2030-01-02: 10:00-11:00 giờ VN vs 19:00-20:00
  const vn = (s) => Date.parse(`${s}+07:00`);
  const normal = computeAmount(120000, vn('2030-01-02T10:00:00'), vn('2030-01-02T11:00:00'), rules);
  const peak = computeAmount(120000, vn('2030-01-02T19:00:00'), vn('2030-01-02T20:00:00'), rules);
  const sat = computeAmount(120000, vn('2030-01-05T10:00:00'), vn('2030-01-05T11:00:00'), rules);
  assert.equal(normal, 120000);
  assert.equal(peak, 150000);
  assert.equal(sat, 138000);
});

test('luồng đầy đủ: đặt phòng → cọc → check-in → check-out → thanh toán → báo cáo', async () => {
  const rooms = (await api('GET', '/rooms', { token: tok.customer })).body.rooms;
  const room = rooms.find((r) => r.code === 'S01');

  const start = inMinutes(10);
  const end = inMinutes(10 + 120);
  const av = await api('GET', `/rooms/availability?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`, { token: tok.customer });
  assert.equal(av.status, 200);
  assert.ok(av.body.rooms.find((r) => r.code === 'S01').available);

  const created = await api('POST', '/bookings', { token: tok.customer, body: { room_id: room.id, start_at: start, end_at: end, guests: 4 } });
  assert.equal(created.status, 201);
  const booking = created.body.booking;
  assert.equal(booking.status, 'pending');
  assert.ok(booking.deposit > 0 && booking.deposit < booking.total_estimate);

  // trùng giờ → 409
  const clash = await api('POST', '/bookings', { token: tok.manager, body: { room_id: room.id, start_at: start, end_at: end, guest_name: 'Khách gọi điện' } });
  assert.equal(clash.status, 409);

  // chưa cọc thì chưa check-in được
  assert.equal((await api('POST', `/stays/check-in/${booking.id}`, { token: tok.staff })).status, 409);

  // khách không được chọn phương thức tiền mặt
  assert.equal((await api('POST', `/bookings/${booking.id}/pay-deposit`, { token: tok.customer, body: { method: 'cash' } })).status, 403);
  const paid = await api('POST', `/bookings/${booking.id}/pay-deposit`, { token: tok.customer, body: { method: 'sandbox' } });
  assert.equal(paid.status, 200);
  assert.equal(paid.body.booking.status, 'confirmed');

  const ci = await api('POST', `/stays/check-in/${booking.id}`, { token: tok.staff });
  assert.equal(ci.status, 201);
  const stayId = ci.body.stay.id;

  const board = (await api('GET', '/rooms/board', { token: tok.staff })).body.rooms.find((r) => r.code === 'S01');
  assert.equal(board.status, 'occupied');

  const ext = await api('POST', `/stays/${stayId}/extend`, { token: tok.staff, body: { minutes: 30 } });
  assert.equal(ext.status, 200);

  const co = await api('POST', `/stays/${stayId}/check-out`, { token: tok.staff });
  assert.equal(co.status, 200);
  const stay = co.body.stay;
  assert.equal(stay.status, 'completed');
  assert.ok(stay.total_amount >= 180000); // tối thiểu 1 giờ
  assert.equal(stay.deposit_paid, booking.deposit);
  assert.equal(stay.amount_due, Math.max(stay.total_amount - booking.deposit, 0));

  const pay = await api('POST', `/stays/${stayId}/pay`, { token: tok.staff, body: { method: 'cash' } });
  assert.equal(pay.status, 200);
  assert.equal(pay.body.stay.paid, 1);
  assert.equal((await api('POST', `/stays/${stayId}/pay`, { token: tok.staff, body: {} })).status, 409);

  // phòng chuyển sang "đang dọn", nhân viên đặt lại sẵn sàng
  const after1 = (await api('GET', '/rooms/board', { token: tok.staff })).body.rooms.find((r) => r.code === 'S01');
  assert.equal(after1.status, 'cleaning');
  assert.equal((await api('PATCH', `/rooms/${room.id}/status`, { token: tok.staff, body: { status: 'available' } })).status, 200);

  // doanh thu = cọc + phần còn lại
  const today = new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
  const rev = await api('GET', `/reports/revenue?from=${today}&to=${today}`, { token: tok.manager });
  assert.equal(rev.status, 200);
  assert.equal(rev.body.total_net, stay.total_amount);

  // audit log ghi lại các thao tác
  const logs = (await api('GET', '/audit?limit=200', { token: tok.manager })).body.logs.map((l) => l.action);
  for (const a of ['booking.create', 'payment.deposit', 'stay.check_in', 'stay.check_out', 'stay.pay']) {
    assert.ok(logs.includes(a), `thiếu log ${a}`);
  }
});

test('IDOR: khách khác không xem/hủy được đơn của người khác', async () => {
  const other = await api('POST', '/auth/register', { body: { full_name: 'Người Khác', email: 'khac@musicbox.test', password: 'Matkhau123' } });
  const rooms = (await api('GET', '/rooms', { token: tok.customer })).body.rooms;
  const room = rooms.find((r) => r.code === 'M01');
  const b = (await api('POST', '/bookings', {
    token: tok.customer,
    body: { room_id: room.id, start_at: inMinutes(60 * 24), end_at: inMinutes(60 * 26), guests: 2 },
  })).body.booking;

  assert.equal((await api('GET', `/bookings/${b.id}`, { token: other.body.access_token })).status, 404);
  assert.equal((await api('POST', `/bookings/${b.id}/cancel`, { token: other.body.access_token })).status, 404);
  const list = (await api('GET', '/bookings', { token: other.body.access_token })).body.bookings;
  assert.equal(list.length, 0);
  assert.equal((await api('GET', `/bookings/${b.id}`, { token: tok.customer })).status, 200);
});

test('hủy đơn: hủy sớm được hoàn cọc, hủy sát giờ mất cọc', async () => {
  const rooms = (await api('GET', '/rooms', { token: tok.customer })).body.rooms;
  const mk = async (code, offsetMin) => {
    const room = rooms.find((r) => r.code === code);
    const b = (await api('POST', '/bookings', {
      token: tok.customer,
      body: { room_id: room.id, start_at: inMinutes(offsetMin), end_at: inMinutes(offsetMin + 60), guests: 2 },
    })).body.booking;
    await api('POST', `/bookings/${b.id}/pay-deposit`, { token: tok.customer, body: { method: 'sandbox' } });
    return b;
  };
  const early = await mk('M02', 60 * 30);
  const late = await mk('M03', 30);
  const c1 = await api('POST', `/bookings/${early.id}/cancel`, { token: tok.customer, body: {} });
  assert.equal(c1.body.refunded, early.deposit);
  const c2 = await api('POST', `/bookings/${late.id}/cancel`, { token: tok.customer, body: {} });
  assert.equal(c2.body.refunded, 0);
  // đã hủy thì không hủy lại được
  assert.equal((await api('POST', `/bookings/${early.id}/cancel`, { token: tok.customer, body: {} })).status, 409);
});

test('khách vãng lai: mở phòng ngay, đổi phòng, check-out', async () => {
  const rooms = (await api('GET', '/rooms', { token: tok.staff })).body.rooms;
  const a = rooms.find((r) => r.code === 'V01');
  const b = rooms.find((r) => r.code === 'V02');
  const w = await api('POST', '/stays/walk-in', { token: tok.staff, body: { room_id: a.id, planned_minutes: 90, guest_name: 'Khách vãng lai', guests: 6 } });
  assert.equal(w.status, 201);
  // phòng đang có khách không mở lại được
  assert.equal((await api('POST', '/stays/walk-in', { token: tok.staff, body: { room_id: a.id, guest_name: 'X' } })).status, 409);
  const moved = await api('POST', `/stays/${w.body.stay.id}/change-room`, { token: tok.staff, body: { room_id: b.id } });
  assert.equal(moved.status, 200);
  assert.equal(moved.body.stay.room_code, 'V02');
  const co = await api('POST', `/stays/${w.body.stay.id}/check-out`, { token: tok.staff });
  assert.equal(co.status, 200);
  assert.equal(co.body.stay.deposit_paid, 0);
  assert.equal(co.body.stay.amount_due, co.body.stay.total_amount);
});

test('ca làm: mở ca, thu tiền, đóng ca có tổng kết', async () => {
  assert.equal((await api('POST', '/shifts/close', { token: tok.staff, body: {} })).status, 409);
  assert.equal((await api('POST', '/shifts/open', { token: tok.staff })).status, 201);
  assert.equal((await api('POST', '/shifts/open', { token: tok.staff })).status, 409);
  const closed = await api('POST', '/shifts/close', { token: tok.staff, body: { cash_counted: 0 } });
  assert.equal(closed.status, 200);
  assert.equal(closed.body.shift.status, 'closed');
  assert.ok('collected_total' in closed.body.summary);
});

test('quản lý: tạo nhân viên, khóa tài khoản thì không đăng nhập được; hoàn tiền thủ công', async () => {
  const created = await api('POST', '/users', {
    token: tok.manager,
    body: { full_name: 'NV Mới', email: 'nv2@musicbox.test', password: 'Nhanvien123', role: 'staff' },
  });
  assert.equal(created.status, 201);
  assert.ok(await login({ email: 'nv2@musicbox.test', password: 'Nhanvien123' }));
  assert.equal((await api('PATCH', `/users/${created.body.id}`, { token: tok.manager, body: { active: false } })).status, 200);
  assert.equal((await api('POST', '/auth/login', { body: { email: 'nv2@musicbox.test', password: 'Nhanvien123' } })).status, 401);

  const payments = (await api('GET', '/payments', { token: tok.manager })).body.payments;
  const deposit = payments.find((p) => p.kind === 'deposit');
  assert.equal((await api('POST', `/payments/${deposit.id}/refund`, { token: tok.staff, body: { reason: 'thử' } })).status, 403);
  assert.equal((await api('POST', `/payments/${deposit.id}/refund`, { token: tok.manager, body: { reason: 'Khách khiếu nại' } })).status, 201);
  assert.equal((await api('POST', `/payments/${deposit.id}/refund`, { token: tok.manager, body: { reason: 'Khách khiếu nại' } })).status, 409);
});

test('dữ liệu sai: id không phải uuid, JSON hỏng, thời gian quá khứ', async () => {
  assert.equal((await api('POST', '/bookings', { token: tok.customer, body: { room_id: 'abc', start_at: inMinutes(60), end_at: inMinutes(120) } })).status, 400);
  const rooms = (await api('GET', '/rooms', { token: tok.customer })).body.rooms;
  assert.equal((await api('POST', '/bookings', { token: tok.customer, body: { room_id: rooms[0].id, start_at: inMinutes(-600), end_at: inMinutes(-500) } })).status, 400);
  const res = await fetch(base + '/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{hỏng' });
  assert.equal(res.status, 400);
});
