import test from 'node:test';
import assert from 'node:assert/strict';
import { PASSWORD, expect, expectRejected, fixture } from './helpers.js';

const signup = (f, body) => f.call(null, 'POST', '/api/auth/signup', body);

test('A01 회원가입 후 로그인하면 학생으로 사용할 수 있다', async (t) => {
  const f = await fixture(t);
  const user = expect(await signup(f, { username: 'new_user', name: '새 학생', password: PASSWORD }), 201);
  assert.equal(user.role, 'STUDENT');
  assert.equal(user.password_hash, undefined);
  const login = expect(await f.call(null, 'POST', '/api/auth/login', { username: 'new_user', password: PASSWORD }), 200);
  f.tokens.newUser = login.accessToken;
  assert.equal(expect(await f.call('newUser', 'GET', '/api/me'), 200).username, 'new_user');
});

test('A02 비밀번호는 원문이 아니라 사용자별 salt를 섞은 해시로 저장한다', async (t) => {
  const f = await fixture(t);
  const rows = f.db.prepare('SELECT * FROM users').all();
  assert.ok(!JSON.stringify(rows).includes(PASSWORD));
  assert.equal(new Set(rows.map((r) => r.password_hash)).size, rows.length);
});

test('A03 이미 있는 아이디로 가입하면 409', async (t) => {
  const f = await fixture(t);
  expect(await signup(f, { username: 'alice', name: '다른 사람', password: PASSWORD }), 409, 'USERNAME_TAKEN');
});

test('A04 잘못된 가입 정보와 사서 역할 지정은 400', async (t) => {
  const f = await fixture(t);
  const ok = { username: 'new_user', name: '이름', password: PASSWORD };
  for (const wrong of [{ username: 'AB' }, { name: ' ' }, { password: 'short' }, { role: 'LIBRARIAN' }]) {
    expect(await signup(f, { ...ok, ...wrong }), 400, 'BAD_INPUT');
  }
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM users').get().n, 3);
});

test('A05 비밀번호가 틀리거나 없는 아이디면 401', async (t) => {
  const f = await fixture(t);
  for (const body of [{ username: 'alice', password: 'wrong' }, { username: 'nobody', password: PASSWORD }]) {
    expect(await f.call(null, 'POST', '/api/auth/login', body), 401, 'INVALID_CREDENTIALS');
  }
});

test('A06 로그인하지 않았거나 위조한 토큰이면 401, 데이터 유지', async (t) => {
  const f = await fixture(t);
  f.tokens.fake = 'not-a-token';
  await expectRejected(f, () => f.request('none', f.books[0]), 401, 'TOKEN_REQUIRED');
  await expectRejected(f, () => f.request('fake', f.books[0]), 401, 'INVALID_TOKEN');
});
