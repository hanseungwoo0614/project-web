import test from 'node:test';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openDb } from '../src/db.js';
import { createUser } from '../src/auth.js';
import { createRepository } from '../src/repository.js';
import { createLoanService } from '../src/loan-service.js';
import { PASSWORD, send, tempDir } from './helpers.js';

test('C01 서버 2개가 마지막 1권을 동시에 승인해도 한 건만 성공한다 (10회)', async (t) => {
  const path = join(tempDir(t), 'shared.sqlite');
  const db = openDb(path);
  const repo = createRepository(db);
  const loans = createLoanService(repo);
  const admin = createUser(db, { username: 'admin', name: '사서', password: PASSWORD, role: 'LIBRARIAN' });
  const students = ['alice', 'bob'].map((u) => createUser(db, { username: u, name: u, password: PASSWORD, role: 'STUDENT' }));

  const env = { ...process.env, DB_PATH: path, JWT_SECRET: randomBytes(48).toString('hex') };
  const workers = [1, 2].map(() => fork(fileURLToPath(new URL('./server-worker.js', import.meta.url)), { env }));
  try {
    const bases = (await Promise.all(workers.map((w) => once(w, 'message')))).map(([port]) => `http://127.0.0.1:${port}`);
    const login = await send(bases[0], '/api/auth/login', { method: 'POST', body: { username: 'admin', password: PASSWORD } });
    const token = login.data.accessToken;

    for (let round = 0; round < 10; round += 1) {
      const book = repo.insertBook({ title: `책 ${round}`, author: '저자', totalCopies: 1 });
      const requests = students.map((s) => loans.request(s, book.id));
      const results = await Promise.all(requests.map((loan, i) =>
        send(bases[i], `/api/loans/${loan.id}/approve`, { token, method: 'POST', body: {} })));

      assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
      assert.equal(results.find((r) => r.status === 409).data.code, 'NO_STOCK');
      assert.equal(repo.book(book.id).availableCopies, 0);

      // 다음 회차가 3권 제한에 걸리지 않도록 정리
      requests.forEach((loan, i) => {
        if (results[i].status === 200) loans.returnBook(admin, loan.id);
        else loans.cancel(students[i], loan.id);
      });
    }
  } finally {
    await Promise.all(workers.map((w) => { const done = once(w, 'exit'); w.kill(); return done; }));
    db.close();
  }
});
