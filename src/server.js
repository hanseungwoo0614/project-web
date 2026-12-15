import { openDb } from './db.js';
import { createApp } from './app.js';

const secret = process.env.JWT_SECRET || '';
if (secret.length < 32) {
  console.error('JWT_SECRET이 없거나 32자보다 짧습니다. .env.example을 참고해 .env를 만들어 주세요.');
  process.exit(1);
}
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT || 3000);

const db = openDb(process.env.DB_PATH || undefined);
if (db.prepare('SELECT COUNT(*) AS n FROM users').get().n === 0) {
  console.warn('DB가 비어 있습니다. npm run db:seed로 예시 데이터를 넣어 주세요.');
}
const server = createApp({ db, secret }).listen(port, host, (err) => {
  if (err) {
    console.error(`서버를 시작하지 못했습니다: ${err.message}`);
    process.exit(1);
  }
  console.log(`도서 대여 서비스 시작: http://${host}:${port}`);
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => { db.close(); process.exit(0); }));
}
