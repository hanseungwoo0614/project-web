import test from 'node:test';
import assert from 'node:assert/strict';
import { expect, expectRejected, fixture } from './helpers.js';

const input = { title: '새 책', author: '새 저자', totalCopies: 2 };

test('B01 사서가 책을 등록·수정·삭제할 수 있다', async (t) => {
  const f = await fixture(t);
  const book = expect(await f.call('admin', 'POST', '/api/books', input), 201);
  assert.equal(book.availableCopies, 2);
  const updated = expect(await f.call('admin', 'PUT', `/api/books/${book.id}`, { ...input, title: '고친 제목', totalCopies: 5 }), 200);
  assert.deepEqual([updated.title, updated.totalCopies, updated.availableCopies], ['고친 제목', 5, 5]);
  assert.equal(expect(await f.call('admin', 'DELETE', `/api/books/${book.id}`), 200).result, 'DELETED');
  assert.equal(f.book(book.id), undefined);
});

test('B02 제목이나 저자로 검색할 수 있다', async (t) => {
  const f = await fixture(t);
  await f.call('admin', 'POST', '/api/books', input);
  for (const q of ['새 책', '새 저자']) {
    const found = expect(await f.call(null, 'GET', `/api/books?q=${encodeURIComponent(q)}`), 200);
    assert.deepEqual(found.map((b) => b.title), ['새 책']);
  }
});

test('B03 학생의 책 관리는 모두 403', async (t) => {
  const f = await fixture(t);
  const path = `/api/books/${f.books[0]}`;
  await expectRejected(f, () => f.call('alice', 'POST', '/api/books', input), 403, 'FORBIDDEN');
  await expectRejected(f, () => f.call('alice', 'PUT', path, input), 403, 'FORBIDDEN');
  await expectRejected(f, () => f.call('alice', 'DELETE', path), 403, 'FORBIDDEN');
  await expectRejected(f, () => f.call('alice', 'POST', `${path}/activate`, {}), 403, 'FORBIDDEN');
  expect(await f.call('alice', 'GET', '/api/admin/books'), 403, 'FORBIDDEN');
});

test('B04 제목 누락이나 잘못된 권수는 400', async (t) => {
  const f = await fixture(t);
  for (const wrong of [{ title: '' }, { author: undefined }, { totalCopies: 0 }, { totalCopies: 1.5 }, { totalCopies: '2' }]) {
    await expectRejected(f, () => f.call('admin', 'POST', '/api/books', { ...input, ...wrong }), 400, 'BAD_INPUT');
  }
});

test('B05 빌려 간 권수보다 적게 줄일 수 없고, 늘리면 남은 권수도 늘어난다', async (t) => {
  const f = await fixture(t);
  const id = f.books[1];
  for (const who of ['alice', 'bob']) {
    expect(await f.act('admin', expect(await f.request(who, id), 201).id, 'approve'), 200);
  }
  await expectRejected(f, () => f.call('admin', 'PUT', `/api/books/${id}`, { ...input, totalCopies: 1 }), 409, 'COPIES_IN_USE');
  assert.equal(expect(await f.call('admin', 'PUT', `/api/books/${id}`, { ...input, totalCopies: 3 }), 200).availableCopies, 1);
});

test('B06 진행 중인 대여가 있으면 삭제 거절, 끝난 기록만 있으면 비활성화', async (t) => {
  const f = await fixture(t);
  const id = f.books[0];
  const loan = expect(await f.request('alice', id), 201);
  await expectRejected(f, () => f.call('admin', 'DELETE', `/api/books/${id}`), 409, 'BOOK_IN_USE');
  expect(await f.act('alice', loan.id, 'cancel'), 200);

  assert.equal(expect(await f.call('admin', 'DELETE', `/api/books/${id}`), 200).result, 'DEACTIVATED');
  assert.ok(!expect(await f.call(null, 'GET', '/api/books'), 200).some((b) => b.id === id));
  await expectRejected(f, () => f.request('alice', id), 404, 'NOT_FOUND');

  expect(await f.call('admin', 'POST', `/api/books/${id}/activate`, {}), 200);
  expect(await f.request('alice', id), 201);
});
