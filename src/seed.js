import { createUser } from './auth.js';
import { inTransaction } from './db.js';
import { createRepository } from './repository.js';
import { createLoanService } from './loan-service.js';

const DAY = 24 * 60 * 60 * 1000;

const sampleBooks = [
  ['웹 서비스 설계 입문', '김하늘', 2],
  ['처음 만나는 데이터베이스', '이도윤', 1],
  ['자바스크립트 기초 연습', '박서진', 3],
  ['운영체제 이야기', '최유나', 2],
  ['알고리즘 문제 풀이', '정민재', 1],
  ['네트워크 한 걸음', '한지우', 2]
]; // 실제 책이 아닌 예시 데이터

// 빈 DB에 예시 계정과 책을 넣는다. student2는 연체 상태를 시연하기 위한 계정이다.
export function seed(db, password) {
  if (typeof password !== 'string' || password.length < 8) {
    throw new Error('SEED_PASSWORD를 8자 이상으로 설정해 주세요.');
  }
  if (db.prepare('SELECT COUNT(*) AS n FROM users').get().n > 0) {
    throw new Error('이미 데이터가 있습니다. 처음부터 다시 만들려면 npm run db:reset을 사용하세요.');
  }
  const repo = createRepository(db);
  const { librarian, student2, books } = inTransaction(db, () => {
    const librarian = createUser(db, { username: 'librarian', name: '도서관 담당자', password, role: 'LIBRARIAN' });
    createUser(db, { username: 'student1', name: '민지', password, role: 'STUDENT' });
    const student2 = createUser(db, { username: 'student2', name: '준호', password, role: 'STUDENT' });
    const books = sampleBooks.map(([title, author, totalCopies]) => repo.insertBook({ title, author, totalCopies }));
    return { librarian, student2, books };
  });
  // 20일 전에 빌린 것으로 만들어 반납 예정일(14일)을 넘긴다.
  const past = createLoanService(repo, () => new Date(Date.now() - 20 * DAY));
  past.approve(librarian, past.request(student2, books[3].id).id);
}
