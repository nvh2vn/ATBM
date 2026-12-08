# MusicBox

Ứng dụng Android quản lý quán karaoke (music box): đặt phòng, thanh toán, vận hành phòng, ca làm, doanh thu.
Đồ án môn An toàn và bảo mật trong phát triển phần mềm di động.

- `server/`: API Node.js (Express 5) + SQLite (`node:sqlite`)
- `mobile/`: app React Native (Android)
- Kế hoạch: [../KeHoach_MusicBox.md](../KeHoach_MusicBox.md) · Thiết kế bảo mật: [../BaoMat_MusicBox.md](../BaoMat_MusicBox.md)

Phiên bản hiện tại: **v1.0-baseline** (chưa gia cố bảo mật 3 lớp; việc đó thuộc Giai đoạn 6).

## Chạy server

Yêu cầu Node.js 22.5+ (đã thử trên Node 26).

```powershell
cd server
npm install
npm start        # http://localhost:3000, tự tạo musicbox.db và dữ liệu mẫu
npm test         # 12 test tích hợp
```

Tài khoản demo (chỉ dùng khi phát triển):

| Vai trò | Email | Mật khẩu |
|---|---|---|
| Quản lý | manager@musicbox.test | Manager@123 |
| Nhân viên | staff1@musicbox.test | Staff@1234 |
| Khách | khach@musicbox.test | Khach@1234 |

## API chính

| Nhóm | Endpoint | Vai trò |
|---|---|---|
| Xác thực | `POST /auth/register`, `/auth/login`, `/auth/refresh`, `/auth/logout`, `GET/PATCH /auth/me`, `POST /auth/change-password` | mọi người |
| Phòng | `GET /rooms`, `/rooms/availability?start&end`, `/rooms/types`, `/rooms/price-rules` | đăng nhập |
| | `GET /rooms/board`, `PATCH /rooms/:id/status` | nhân viên+ |
| | `POST /rooms`, `/rooms/types`, `/rooms/price-rules`, `PATCH /rooms/types/:id`, `DELETE /rooms/price-rules/:id` | quản lý |
| Đặt phòng | `POST /bookings`, `GET /bookings`, `GET /bookings/:id`, `POST /bookings/:id/pay-deposit`, `POST /bookings/:id/cancel` | khách (của mình) / nhân viên+ |
| Vận hành | `POST /stays/check-in/:bookingId`, `/stays/walk-in`, `/stays/:id/extend`, `/stays/:id/change-room`, `/stays/:id/check-out`, `/stays/:id/pay`, `GET /stays` | nhân viên+ |
| Thanh toán | `GET /payments`, `POST /payments/:id/refund` | đăng nhập / quản lý |
| Ca làm | `POST /shifts/open`, `/shifts/close`, `GET /shifts`, `POST /shifts`, `DELETE /shifts/:id` | nhân viên+ / quản lý xếp ca |
| Báo cáo | `GET /reports/summary`, `/reports/revenue`, `/reports/by-room`, `/reports/by-staff`, `/reports/occupancy` | quản lý |
| Quản trị | `GET/POST/PATCH /users`, `GET /audit` | quản lý |

## Quy tắc nghiệp vụ

- Tiền tính theo bước 15 phút; giờ cao điểm 18–24h ×1.25, cuối tuần ×1.15 (lấy hệ số lớn nhất). Tối thiểu tính 1 giờ khi check-out.
- Đặt phòng 1–8 giờ; đặt cọc 30%; giữ chỗ chờ cọc 15 phút; kiểm tra trùng lịch trong transaction.
- Hủy trước giờ bắt đầu từ 2 giờ trở lên được hoàn cọc; quản lý có thể ép hoàn.
- Thanh toán chạy ở chế độ **sandbox** (không có tiền thật).
- Giờ địa phương cố định UTC+7; mọi thời gian lưu dạng ISO UTC.

## Ghi chú về baseline

Đã có ngay từ đầu: băm mật khẩu scrypt, truy vấn tham số hóa, validate đầu vào bằng zod, UUID cho khóa chính,
RBAC ở server, kiểm tra sở hữu đơn đặt phòng, giá tính ở server, audit log, refresh token lưu dạng băm.

Chưa có (làm ở Giai đoạn 6): rate limiting/khóa tài khoản, xoay vòng refresh token, JWT ES256, nonce/timestamp chống replay,
ký ECDSA hóa đơn, mã hóa cột nhạy cảm, helmet/CORS chặt, SSL pinning và các biện pháp phía thiết bị.
