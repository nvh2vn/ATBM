// Giờ hiển thị cố định theo UTC+7 để khớp với server, bất kể múi giờ của thiết bị.
const VN = 7 * 3600000;
const p2 = (n: number) => String(n).padStart(2, '0');

export function money(n: number | null | undefined): string {
  if (n === null || n === undefined) {
    return '—';
  }
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.') + 'đ';
}

export function vnParts(iso: string) {
  const d = new Date(Date.parse(iso) + VN);
  return {
    y: d.getUTCFullYear(),
    mo: d.getUTCMonth() + 1,
    d: d.getUTCDate(),
    h: d.getUTCHours(),
    mi: d.getUTCMinutes(),
    dow: d.getUTCDay(),
  };
}

export function fmtTime(iso: string | null | undefined): string {
  if (!iso) {
    return '—';
  }
  const t = vnParts(iso);
  return `${p2(t.h)}:${p2(t.mi)}`;
}

export function fmtDate(iso: string): string {
  const t = vnParts(iso);
  return `${p2(t.d)}/${p2(t.mo)}/${t.y}`;
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) {
    return '—';
  }
  const t = vnParts(iso);
  return `${p2(t.h)}:${p2(t.mi)} ${p2(t.d)}/${p2(t.mo)}`;
}

export function fmtRange(startIso: string, endIso: string): string {
  return `${fmtDate(startIso)}  ${fmtTime(startIso)} – ${fmtTime(endIso)}`;
}

/** Tạo ISO UTC từ ngày giờ theo giờ Việt Nam. */
export function vnToIso(y: number, mo: number, d: number, h: number, mi: number): string {
  return new Date(`${y}-${p2(mo)}-${p2(d)}T${p2(h)}:${p2(mi)}:00+07:00`).toISOString();
}

export function todayVn(): { y: number; mo: number; d: number } {
  const t = vnParts(new Date().toISOString());
  return { y: t.y, mo: t.mo, d: t.d };
}

export function isoDateVn(offsetDays = 0): string {
  const d = new Date(Date.now() + VN + offsetDays * 86400000);
  return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}`;
}

const DOW = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
export const dowLabel = (n: number) => DOW[n];

export const BOOKING_STATUS: Record<string, string> = {
  pending: 'Chờ đặt cọc',
  confirmed: 'Đã xác nhận',
  checked_in: 'Đang hát',
  completed: 'Hoàn thành',
  cancelled: 'Đã hủy',
};

export const ROOM_STATUS: Record<string, string> = {
  available: 'Trống',
  occupied: 'Đang hát',
  cleaning: 'Đang dọn',
  maintenance: 'Bảo trì',
};

export const ROLE_LABEL: Record<string, string> = {
  customer: 'Khách hàng',
  staff: 'Nhân viên',
  manager: 'Quản lý',
};

export const METHOD_LABEL: Record<string, string> = {
  cash: 'Tiền mặt',
  transfer: 'Chuyển khoản',
  sandbox: 'Cổng online (thử nghiệm)',
};

export const KIND_LABEL: Record<string, string> = {
  deposit: 'Đặt cọc',
  final: 'Thanh toán',
  refund: 'Hoàn tiền',
};
