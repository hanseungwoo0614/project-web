import { openDb } from '../src/db.js';
import { seed } from '../src/seed.js';

const db = openDb(process.env.DB_PATH || undefined);
try {
  seed(db, process.env.SEED_PASSWORD);
  console.log('예시 데이터를 넣었습니다. 계정: librarian(사서), student1(학생), student2(연체 중인 학생)');
} catch (err) {
  console.error(err.message);
  process.exitCode = 1;
} finally {
  db.close();
}
