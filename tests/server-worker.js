// concurrency.test.js가 별도 프로세스로 실행하는 서버
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';

const db = openDb(process.env.DB_PATH);
const server = createApp({ db, secret: process.env.JWT_SECRET }).listen(0, '127.0.0.1', () => process.send(server.address().port));
