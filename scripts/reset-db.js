import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { rmSync } from 'node:fs';
import { defaultDbPath, openDb } from '../src/db.js';
import { seed } from '../src/seed.js';

const path = process.env.DB_PATH || defaultDbPath;
const password = process.env.SEED_PASSWORD;
// 지우기 전에 먼저 확인해서, 비밀번호가 없어 빈 DB만 남는 일을 막는다.
if (!password || password.length < 8) {
  console.error('SEED_PASSWORD를 8자 이상으로 설정해 주세요.');
  process.exit(1);
}

console.log('서버를 먼저 종료하세요. 아래 DB의 모든 데이터를 지우고 예시 데이터를 다시 넣습니다.');
console.log(path);
const prompt = createInterface({ input: stdin, output: stdout });
const answer = await prompt.question('계속하려면 RESET 입력: ');
prompt.close();

if (answer !== 'RESET') {
  console.log('취소했습니다.');
} else {
  for (const suffix of ['', '-journal', '-wal', '-shm']) rmSync(path + suffix, { force: true });
  const db = openDb(path);
  seed(db, password);
  db.close();
  console.log('초기화했습니다.');
}
