import { fmtDateTime, fmtRange, isoDateVn, money, vnToIso } from '../src/format';

test('money format dùng dấu chấm ngăn cách nghìn', () => {
  expect(money(0)).toBe('0đ');
  expect(money(1234567)).toBe('1.234.567đ');
  expect(money(null)).toBe('—');
});

test('thời gian hiển thị theo giờ Việt Nam (UTC+7)', () => {
  // 19:30 giờ VN = 12:30 UTC
  expect(fmtDateTime('2030-01-02T12:30:00.000Z')).toBe('19:30 02/01');
  expect(fmtRange('2030-01-02T12:00:00.000Z', '2030-01-02T14:00:00.000Z')).toBe('02/01/2030  19:00 – 21:00');
});

test('vnToIso chuyển giờ VN sang UTC', () => {
  expect(vnToIso(2030, 1, 2, 19, 30)).toBe('2030-01-02T12:30:00.000Z');
});

test('isoDateVn trả về định dạng YYYY-MM-DD', () => {
  expect(isoDateVn(0)).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});
