import express from 'express';
import cors from 'cors';
import { HttpError } from './errors.js';
import { authenticate, requireRole } from './auth.js';
import authRoutes from './routes/auth.js';
import userRoutes from './routes/users.js';
import roomRoutes from './routes/rooms.js';
import bookingRoutes from './routes/bookings.js';
import stayRoutes from './routes/stays.js';
import paymentRoutes from './routes/payments.js';
import shiftRoutes from './routes/shifts.js';
import reportRoutes from './routes/reports.js';
import auditRoutes from './routes/audit.js';

export function createApp(db) {
  const app = express();
  app.disable('x-powered-by');
  app.use(cors());
  app.use(express.json({ limit: '100kb' }));

  const auth = authenticate(db);
  const staff = requireRole('staff', 'manager');
  const manager = requireRole('manager');

  app.get('/health', (_req, res) => res.json({ ok: true }));

  app.use('/auth', authRoutes(db));
  app.use('/rooms', auth, roomRoutes(db));
  app.use('/bookings', auth, bookingRoutes(db));
  app.use('/payments', auth, paymentRoutes(db));
  app.use('/stays', auth, staff, stayRoutes(db));
  app.use('/shifts', auth, staff, shiftRoutes(db));
  app.use('/users', auth, manager, userRoutes(db));
  app.use('/reports', auth, manager, reportRoutes(db));
  app.use('/audit', auth, manager, auditRoutes(db));

  app.use((_req, res) => res.status(404).json({ error: 'Không tìm thấy đường dẫn' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: err.message, details: err.details });
    }
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON không hợp lệ' });
    console.error(err);
    res.status(500).json({ error: 'Lỗi máy chủ' });
  });

  return app;
}
