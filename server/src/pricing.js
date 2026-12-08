// Tính tiền phòng theo bước 15 phút, có hệ số giờ cao điểm / cuối tuần.
// Giờ địa phương cố định UTC+7 (Việt Nam). Tiền tính bằng VND (số nguyên).

const STEP_MS = 15 * 60 * 1000;
const VN_OFFSET_MS = 7 * 60 * 60 * 1000;

export const MIN_BILL_MINUTES = 60; // tối thiểu tính 1 giờ
export const DEPOSIT_RATE = 0.3; // đặt cọc 30%
export const CANCEL_FREE_HOURS = 2; // hủy trước 2 giờ thì hoàn cọc
export const PENDING_HOLD_MINUTES = 15; // giữ chỗ chờ thanh toán cọc
export const MIN_BOOKING_MINUTES = 60;
export const MAX_BOOKING_MINUTES = 8 * 60;

export function roundMoney(v) {
  return Math.round(v / 1000) * 1000;
}

function multiplierAt(ms, rules) {
  const local = new Date(ms + VN_OFFSET_MS);
  const hour = local.getUTCHours() + local.getUTCMinutes() / 60;
  const dow = local.getUTCDay(); // 0 = CN, 6 = T7
  const weekend = dow === 0 || dow === 6;
  let m = 1;
  for (const r of rules) {
    if (r.weekend_only && !weekend) continue;
    if (hour >= r.start_hour && hour < r.end_hour) m = Math.max(m, r.multiplier);
  }
  return m;
}

/** Tổng tiền cho khoảng [startMs, endMs). Bước 15 phút, phần lẻ tính tròn bước. */
export function computeAmount(pricePerHour, startMs, endMs, rules) {
  let total = 0;
  for (let t = startMs; t < endMs; t += STEP_MS) {
    total += (pricePerHour / 4) * multiplierAt(t, rules);
  }
  return roundMoney(total);
}

export function depositFor(total) {
  return roundMoney(total * DEPOSIT_RATE);
}
