// SQL만 모아 둔 파일. 권한과 업무 규칙은 book-service.js와 loan-service.js에서 검사한다.
const bookColumns = `
  id, title, author, total_copies AS totalCopies, available_copies AS availableCopies, active`;

const loanSelect = `
  SELECT l.id, l.book_id AS bookId, b.title AS bookTitle, l.user_id AS userId, u.name AS userName, l.status,
         l.requested_at AS requestedAt, l.borrowed_at AS borrowedAt, l.due_at AS dueAt, l.returned_at AS returnedAt
  FROM loans l JOIN books b ON b.id = l.book_id JOIN users u ON u.id = l.user_id`;

const toBook = (row) => row && { ...row, active: row.active === 1 };

export function createRepository(db) {
  return {
    db,

    // 책
    books({ q = '', includeInactive = false } = {}) {
      return db.prepare(`
        SELECT ${bookColumns} FROM books
        WHERE (active = 1 OR ?) AND (instr(lower(title), lower(?)) > 0 OR instr(lower(author), lower(?)) > 0)
        ORDER BY title, id`).all(includeInactive ? 1 : 0, q, q).map(toBook);
    },
    book(id) {
      return toBook(db.prepare(`SELECT ${bookColumns} FROM books WHERE id = ?`).get(id));
    },
    insertBook({ title, author, totalCopies }) {
      const r = db.prepare('INSERT INTO books(title, author, total_copies, available_copies) VALUES (?, ?, ?, ?)')
        .run(title, author, totalCopies, totalCopies);
      return this.book(Number(r.lastInsertRowid));
    },
    updateBook(id, { title, author, totalCopies, availableCopies }) {
      db.prepare('UPDATE books SET title = ?, author = ?, total_copies = ?, available_copies = ? WHERE id = ?')
        .run(title, author, totalCopies, availableCopies, id);
      return this.book(id);
    },
    setBookActive(id, active) {
      db.prepare('UPDATE books SET active = ? WHERE id = ?').run(active ? 1 : 0, id);
      return this.book(id);
    },
    deleteBook(id) {
      db.prepare('DELETE FROM books WHERE id = ?').run(id);
    },
    changeAvailable(id, delta) {
      db.prepare('UPDATE books SET available_copies = available_copies + ? WHERE id = ?').run(delta, id);
    },
    loanCounts(bookId) {
      return db.prepare(`
        SELECT COUNT(*) AS total, COUNT(CASE WHEN status IN ('REQUESTED', 'BORROWED') THEN 1 END) AS open
        FROM loans WHERE book_id = ?`).get(bookId);
    },

    // 대여
    loan(id) {
      return db.prepare(`${loanSelect} WHERE l.id = ?`).get(id);
    },
    loansOf(userId) {
      return db.prepare(`${loanSelect} WHERE l.user_id = ? ORDER BY l.id DESC`).all(userId);
    },
    loans(status = null) {
      return db.prepare(`${loanSelect} WHERE (? IS NULL OR l.status = ?) ORDER BY l.id DESC`).all(status, status);
    },
    openLoans(userId) {
      return db.prepare(`${loanSelect} WHERE l.user_id = ? AND l.status IN ('REQUESTED', 'BORROWED')`).all(userId);
    },
    insertLoan(bookId, userId, requestedAt) {
      const r = db.prepare("INSERT INTO loans(book_id, user_id, status, requested_at) VALUES (?, ?, 'REQUESTED', ?)")
        .run(bookId, userId, requestedAt);
      return this.loan(Number(r.lastInsertRowid));
    },
    updateLoan(id, { status, borrowedAt = null, dueAt = null, returnedAt = null }) {
      db.prepare(`
        UPDATE loans SET status = ?, borrowed_at = COALESCE(?, borrowed_at),
          due_at = COALESCE(?, due_at), returned_at = COALESCE(?, returned_at)
        WHERE id = ?`).run(status, borrowedAt, dueAt, returnedAt, id);
      return this.loan(id);
    },

    // 변경 이력
    addHistory({ loanId, actorId, action, fromStatus = null, toStatus, reason = null, createdAt }) {
      db.prepare(`
        INSERT INTO loan_history(loan_id, actor_id, action, from_status, to_status, reason, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`).run(loanId, actorId, action, fromStatus, toStatus, reason, createdAt);
    },
    history(loanId) {
      return db.prepare(`
        SELECT h.id, h.action, h.from_status AS fromStatus, h.to_status AS toStatus, h.reason,
               u.name AS actorName, h.created_at AS createdAt
        FROM loan_history h JOIN users u ON u.id = h.actor_id
        WHERE h.loan_id = ? ORDER BY h.id`).all(loanId);
    }
  };
}
