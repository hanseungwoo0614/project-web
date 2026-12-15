import test from 'node:test';
import assert from 'node:assert/strict';
import { dueDate } from '../src/loan-service.js';
import { DAY, expect, expectRejected, fixture } from './helpers.js';

async function requested(f, who = 'alice', bookId = f.books[0]) {
  return expect(await f.request(who, bookId), 201);
}
async function borrowed(f, who, bookId) {
  const loan = await requested(f, who, bookId);
  return expect(await f.act('admin', loan.id, 'approve'), 200);
}

test('L01 신청 → 승인 → 반납하면 재고와 이력이 맞게 바뀐다', async (t) => {
  const f = await fixture(t);
  const id = f.books[0];
  const loan = await requested(f);
  assert.equal(loan.status, 'REQUESTED');
  assert.equal(f.book(id).availableCopies, 1); // 신청만으로는 줄지 않는다

  assert.equal(expect(await f.act('admin', loan.id, 'approve'), 200).status, 'BORROWED');
  assert.equal(f.book(id).availableCopies, 0);

  const returned = expect(await f.act('admin', loan.id, 'return'), 200);
  assert.equal(returned.status, 'RETURNED');
  assert.ok(returned.returnedAt);
  assert.equal(f.book(id).availableCopies, 1);

  const history = expect(await f.call('alice', 'GET', `/api/loans/${loan.id}/history`), 200);
  assert.deepEqual(history.map((h) => [h.action, h.fromStatus, h.toStatus, h.actorName]), [
    ['REQUEST', null, 'REQUESTED', 'alice'],
    ['APPROVE', 'REQUESTED', 'BORROWED', 'admin'],
    ['RETURN', 'BORROWED', 'RETURNED', 'admin']
  ]);
  await requested(f); // 반납한 책은 다시 신청할 수 있다
});

test('L02 반납 예정일은 한국 날짜로 14일 뒤 하루의 끝', () => {
  // 한국 시간 12월 2일 00:30 (UTC로는 12월 1일)
  assert.equal(dueDate(new Date('2026-12-01T15:30:00Z')).toISOString(), '2026-12-16T14:59:59.999Z');
  // 한국 시간 12월 1일 23:30
  assert.equal(dueDate(new Date('2026-12-01T14:30:00Z')).toISOString(), '2026-12-15T14:59:59.999Z');
});

test('L03 본인의 신청은 취소할 수 있지만 다른 사람은 취소할 수 없다', async (t) => {
  const f = await fixture(t);
  const loan = await requested(f);
  for (const who of ['bob', 'admin']) {
    await expectRejected(f, () => f.act(who, loan.id, 'cancel'), 403, 'FORBIDDEN');
  }
  assert.equal(expect(await f.act('alice', loan.id, 'cancel'), 200).status, 'CANCELLED');
});

test('L04 학생은 승인·거절·반납·전체 조회를 할 수 없고, 사서는 신청할 수 없다', async (t) => {
  const f = await fixture(t);
  const loan = await requested(f);
  await expectRejected(f, () => f.act('alice', loan.id, 'approve'), 403, 'FORBIDDEN');
  await expectRejected(f, () => f.act('alice', loan.id, 'reject', { reason: '사유입니다' }), 403, 'FORBIDDEN');
  await expectRejected(f, () => f.act('alice', loan.id, 'return'), 403, 'FORBIDDEN');
  await expectRejected(f, () => f.request('admin', f.books[1]), 403, 'FORBIDDEN');
  expect(await f.call('alice', 'GET', '/api/loans'), 403, 'FORBIDDEN');
  expect(await f.call('bob', 'GET', `/api/loans/${loan.id}/history`), 403, 'FORBIDDEN');
});

test('L05 거절에는 사유가 필요하고 이력에 남는다', async (t) => {
  const f = await fixture(t);
  const loan = await requested(f);
  await expectRejected(f, () => f.act('admin', loan.id, 'reject'), 400, 'BAD_INPUT');
  assert.equal(expect(await f.act('admin', loan.id, 'reject', { reason: '훼손된 책' }), 200).status, 'REJECTED');
  assert.equal(f.db.prepare("SELECT reason FROM loan_history WHERE action = 'REJECT'").get().reason, '훼손된 책');
});

test('L06 끝난 대여(취소·거절·반납)는 어떤 작업으로도 바꿀 수 없다', async (t) => {
  const f = await fixture(t);
  const cancelled = await requested(f, 'alice', f.books[1]);
  await f.act('alice', cancelled.id, 'cancel');
  const rejected = await requested(f, 'alice', f.books[2]);
  await f.act('admin', rejected.id, 'reject', { reason: '사유입니다' });
  const returned = await borrowed(f, 'alice', f.books[3]);
  await f.act('admin', returned.id, 'return');

  for (const loan of [cancelled, rejected, returned]) {
    await expectRejected(f, () => f.act('alice', loan.id, 'cancel'), 409, 'INVALID_STATE');
    await expectRejected(f, () => f.act('admin', loan.id, 'approve'), 409, 'INVALID_STATE');
    await expectRejected(f, () => f.act('admin', loan.id, 'reject', { reason: '사유입니다' }), 409, 'INVALID_STATE');
    await expectRejected(f, () => f.act('admin', loan.id, 'return'), 409, 'INVALID_STATE');
  }
});

test('L07 대여 중에는 취소할 수 없고, 신청 상태에서는 반납할 수 없다', async (t) => {
  const f = await fixture(t);
  const loan = await requested(f);
  await expectRejected(f, () => f.act('admin', loan.id, 'return'), 409, 'INVALID_STATE');
  await f.act('admin', loan.id, 'approve');
  await expectRejected(f, () => f.act('alice', loan.id, 'cancel'), 409, 'INVALID_STATE');
});

test('L08 같은 신청을 동시에 두 번 보내도 기록은 하나', async (t) => {
  const f = await fixture(t);
  const results = await Promise.all([f.request('alice', f.books[1]), f.request('alice', f.books[1])]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM loans').get().n, 1);
});

test('L09 승인과 반납을 두 번 보내도 재고는 한 번만 바뀐다', async (t) => {
  const f = await fixture(t);
  const id = f.books[1];
  const loan = await requested(f, 'alice', id);
  for (const [action, available] of [['approve', 1], ['return', 2]]) {
    const results = await Promise.all([f.act('admin', loan.id, action), f.act('admin', loan.id, action)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    assert.equal(f.book(id).availableCopies, available);
  }
});

test('L10 신청과 대여를 합쳐 3권까지만 가능하다', async (t) => {
  const f = await fixture(t);
  await borrowed(f, 'alice', f.books[0]);
  const second = await requested(f, 'alice', f.books[1]);
  await requested(f, 'alice', f.books[2]);
  await expectRejected(f, () => f.request('alice', f.books[3]), 409, 'LOAN_LIMIT');
  await f.act('alice', second.id, 'cancel');
  await requested(f, 'alice', f.books[3]); // 하나를 취소하면 다시 가능
});

test('L11 남은 책이 없으면 승인 거절, 반납되면 승인 가능', async (t) => {
  const f = await fixture(t);
  const first = await borrowed(f, 'alice', f.books[0]);
  const second = await requested(f, 'bob', f.books[0]);
  await expectRejected(f, () => f.act('admin', second.id, 'approve'), 409, 'NO_STOCK');
  await f.act('admin', first.id, 'return');
  expect(await f.act('admin', second.id, 'approve'), 200);
});

test('L12 연체 중이면 신청도 승인도 거절되고, 반납하면 풀린다', async (t) => {
  const f = await fixture(t);
  const late = await borrowed(f, 'alice', f.books[0]);
  const waiting = await requested(f, 'alice', f.books[1]);

  f.time.now = new Date(late.dueAt).getTime(); // 예정일 당일까지는 연체가 아니다
  assert.ok(expect(await f.call('alice', 'GET', '/api/loans/mine'), 200).every((l) => !l.overdue));

  f.time.now += DAY;
  const mine = expect(await f.call('alice', 'GET', '/api/loans/mine'), 200);
  assert.deepEqual(mine.filter((l) => l.overdue).map((l) => l.id), [late.id]);
  await expectRejected(f, () => f.request('alice', f.books[2]), 409, 'HAS_OVERDUE');
  await expectRejected(f, () => f.act('admin', waiting.id, 'approve'), 409, 'HAS_OVERDUE');

  expect(await f.act('admin', late.id, 'return'), 200);
  expect(await f.act('admin', waiting.id, 'approve'), 200);
});

test('L13 없는 책·대여 기록은 404, 잘못된 번호·본문은 400', async (t) => {
  const f = await fixture(t);
  await expectRejected(f, () => f.request('alice', 999), 404, 'NOT_FOUND');
  await expectRejected(f, () => f.act('admin', 999, 'approve'), 404, 'NOT_FOUND');
  await expectRejected(f, () => f.request('alice', 'abc'), 400, 'BAD_INPUT');
  await expectRejected(f, () => f.call('alice', 'POST', `/api/books/${f.books[0]}/loans`, { userId: 2 }), 400, 'BAD_INPUT');
  const broken = await fetch(`${f.base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' });
  assert.equal(broken.status, 400);
});

test('L14 처리 도중 이력 저장이 실패하면 상태와 재고도 모두 되돌린다', async (t) => {
  const f = await fixture(t);
  const errors = t.mock.method(console, 'error', () => {}); // 일부러 낸 오류가 출력되지 않게 한다
  // 마지막 단계인 이력 저장을 DB 트리거로 실패시킨다.
  const failHistory = (action) => f.db.exec(`CREATE TRIGGER fail_history BEFORE INSERT ON loan_history
    WHEN NEW.action = '${action}' BEGIN SELECT RAISE(ABORT, 'TEST_FAILURE'); END`);
  const recover = () => f.db.exec('DROP TRIGGER fail_history');

  failHistory('REQUEST');
  await expectRejected(f, () => f.request('alice', f.books[0]), 500, 'INTERNAL_ERROR');
  recover();
  const loan = await requested(f);

  for (const action of ['approve', 'return']) {
    failHistory(action.toUpperCase());
    await expectRejected(f, () => f.act('admin', loan.id, action), 500, 'INTERNAL_ERROR');
    recover();
    expect(await f.act('admin', loan.id, action), 200); // 원인이 사라지면 정상 처리
  }
  assert.equal(errors.mock.callCount(), 3);
});
