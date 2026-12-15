import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const defaultDbPath = fileURLToPath(new URL('../data/library.sqlite', import.meta.url));

// 서비스가 먼저 규칙을 검사하고, 아래 CHECK·UNIQUE 제약이 마지막으로 한 번 더 막는다.
const schema = `
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('STUDENT', 'LIBRARIAN')),
    salt TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS books (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    author TEXT NOT NULL,
    total_copies INTEGER NOT NULL CHECK (total_copies > 0),
    available_copies INTEGER NOT NULL CHECK (available_copies BETWEEN 0 AND total_copies),
    active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1))
  );

  CREATE TABLE IF NOT EXISTS loans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    book_id INTEGER NOT NULL REFERENCES books(id),
    user_id INTEGER NOT NULL REFERENCES users(id),
    status TEXT NOT NULL CHECK (status IN ('REQUESTED', 'BORROWED', 'RETURNED', 'CANCELLED', 'REJECTED')),
    requested_at TEXT NOT NULL,
    borrowed_at TEXT,
    due_at TEXT,
    returned_at TEXT
  );

  -- 같은 학생이 같은 책을 신청 중이거나 대여 중인 기록은 하나만 허용한다.
  -- 반납·취소·거절된 기록은 제외되므로 나중에 다시 빌릴 수 있다.
  CREATE UNIQUE INDEX IF NOT EXISTS one_open_loan_per_book
    ON loans(book_id, user_id) WHERE status IN ('REQUESTED', 'BORROWED');
  CREATE INDEX IF NOT EXISTS loans_by_user ON loans(user_id, status);

  CREATE TABLE IF NOT EXISTS loan_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    loan_id INTEGER NOT NULL REFERENCES loans(id),
    actor_id INTEGER NOT NULL REFERENCES users(id),
    action TEXT NOT NULL CHECK (action IN ('REQUEST', 'CANCEL', 'APPROVE', 'REJECT', 'RETURN')),
    from_status TEXT,
    to_status TEXT NOT NULL,
    reason TEXT,
    created_at TEXT NOT NULL
  );
`;

export function openDb(path = defaultDbPath) {
  mkdirSync(dirname(resolve(path)), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  db.exec(schema);
  return db;
}

// 검사부터 저장까지 하나로 묶는다. 중간에 오류가 나면 전부 되돌린다.
// BEGIN IMMEDIATE는 시작할 때 쓰기 잠금을 잡아, 검사와 저장 사이에 다른 변경이 끼어들지 못하게 한다.
export function inTransaction(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw err;
  }
}
