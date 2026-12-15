import { inTransaction } from './db.js';
import { conflict, forbidden, missing } from './errors.js';

export function createBookService(repo) {
  const { db } = repo;

  function requireLibrarian(actor) {
    if (actor.role !== 'LIBRARIAN') throw forbidden();
  }
  function findBook(id) {
    const book = repo.book(id);
    if (!book) throw missing('책');
    return book;
  }

  return {
    listAll(actor, q) {
      requireLibrarian(actor);
      return repo.books({ q, includeInactive: true });
    },

    create(actor, input) {
      requireLibrarian(actor);
      return repo.insertBook(input);
    },

    // 전체 권수를 바꾸면 남은 권수도 같은 만큼 바뀐다. 이미 빌려 간 권수보다 적게는 줄일 수 없다.
    update(actor, id, input) {
      requireLibrarian(actor);
      return inTransaction(db, () => {
        const book = findBook(id);
        const borrowed = book.totalCopies - book.availableCopies;
        if (input.totalCopies < borrowed) {
          throw conflict('COPIES_IN_USE', `현재 ${borrowed}권이 대여 중이라 그보다 적게 줄일 수 없습니다.`);
        }
        return repo.updateBook(id, { ...input, availableCopies: input.totalCopies - borrowed });
      });
    },

    // 대여 기록이 있으면 이력이 끊기지 않도록 삭제 대신 비활성화한다.
    remove(actor, id) {
      requireLibrarian(actor);
      return inTransaction(db, () => {
        findBook(id);
        const counts = repo.loanCounts(id);
        if (counts.open > 0) throw conflict('BOOK_IN_USE', '신청 중이거나 대여 중인 기록이 있어 삭제할 수 없습니다.');
        if (counts.total > 0) {
          repo.setBookActive(id, false);
          return { result: 'DEACTIVATED' };
        }
        repo.deleteBook(id);
        return { result: 'DELETED' };
      });
    },

    activate(actor, id) {
      requireLibrarian(actor);
      findBook(id);
      return repo.setBookActive(id, true);
    }
  };
}
