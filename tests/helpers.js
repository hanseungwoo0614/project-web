import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import { openDb } from '../src/db.js';
import { createApp } from '../src/app.js';
import { createUser } from '../src/auth.js';
import { createRepository } from '../src/repository.js';

export const PASSWORD = 'test-only-password';
export const DAY = 24 * 60 * 60 * 1000;

export function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'library-loan-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export async function send(base, path, { token, method = 'GET', body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, data: await res.json() };
}

// 테스트마다 새 임시 DB와 서버를 만든다. time.now를 바꾸면 연체 상황을 만들 수 있다.
export async function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'library-loan-'));
  const db = openDb(join(dir, 'test.sqlite'));
  for (const [username, role] of [['alice', 'STUDENT'], ['bob', 'STUDENT'], ['admin', 'LIBRARIAN']]) {
    createUser(db, { username, name: username, password: PASSWORD, role });
  }
  const repo = createRepository(db);
  // 책 1은 1권, 나머지는 2권
  const books = [1, 2, 2, 2].map((totalCopies, i) => repo.insertBook({ title: `책 ${i + 1}`, author: '저자', totalCopies }).id);

  const time = { now: Date.now() };
  const server = createApp({ db, secret: randomBytes(48).toString('hex'), clock: () => new Date(time.now) }).listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const tokens = {};
  for (const username of ['alice', 'bob', 'admin']) {
    tokens[username] = (await send(base, '/api/auth/login', { method: 'POST', body: { username, password: PASSWORD } })).data.accessToken;
  }
  const call = (who, method, path, body) => send(base, path, { token: tokens[who], method, body });

  return {
    db, base, books, time, tokens, call,
    request: (who, bookId) => call(who, 'POST', `/api/books/${bookId}/loans`, {}),
    act: (who, loanId, action, body = {}) => call(who, 'POST', `/api/loans/${loanId}/${action}`, body),
    book: (id) => repo.book(id),
    // 책·대여·이력 전체. 거절된 요청의 앞뒤를 비교해 아무것도 바뀌지 않았음을 확인한다.
    snapshot: () => ['books', 'loans', 'loan_history'].map((table) => db.prepare(`SELECT * FROM ${table} ORDER BY id`).all())
  };
}

export function expect(res, status, code) {
  assert.equal(res.status, status, JSON.stringify(res.data));
  if (code) {
    assert.equal(res.data.code, code);
    assert.ok(res.data.message, '실패 이유가 있어야 한다');
  }
  return res.data;
}

// 요청이 거절되고 데이터도 그대로인지 함께 확인한다.
export async function expectRejected(f, run, status, code) {
  const before = f.snapshot();
  expect(await run(), status, code);
  assert.deepEqual(f.snapshot(), before);
}
