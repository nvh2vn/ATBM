import { openDb } from './db.js';
import { createApp } from './app.js';
import { seed } from './seed.js';
import { config } from './auth.js';

const db = openDb();
if (process.env.NODE_ENV !== 'production') seed(db);
if (process.env.NODE_ENV === 'production' && config.jwtSecret === 'dev-only-secret-change-me') {
  console.error('Thiếu JWT_SECRET ở môi trường production');
  process.exit(1);
}

const port = Number(process.env.PORT || 3000);
createApp(db).listen(port, '0.0.0.0', () => console.log(`MusicBox API chạy tại http://localhost:${port}`));
