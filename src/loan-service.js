import { inTransaction } from './db.js';
import { conflict, forbidden, missing } from './errors.js';

export const MAX_OPEN_LOANS = 3;
export const LOAN_DAYS = 14;

const DAY = 24 * 60 * 60 * 1000;
const KST = 9 * 60 * 60 * 1000;

// 반납 예정일: 빌린 날(한국 날짜)부터 14일 뒤 하루가 끝나는 시각
export function dueDate(borrowedAt) {
  const startOfDayKst = Math.floor((borrowedAt.getTime() + KST) / DAY) * DAY - KST;
  return new Date(startOfDayKst + (LOAN_DAYS + 1) * DAY - 1);
}

export function createLoanService(repo, clock = () => new Date()) {
  const { db } = repo;

  // 연체는 상태로 저장하지 않고 반납 예정일과 현재 시각을 비교해 판단한다.
  const isOverdue = (loan, now) => loan.status === 'BORROWED' && loan.dueAt < now.toISOString();
  const view = (loan, now = clock()) => ({ ...loan, overdue: isOverdue(loan, now) });

  function requireLibrarian(actor) {
    if (actor.role !== 'LIBRARIAN') throw forbidden();
  }
  function findLoan(id) {
    const loan = repo.loan(id);
    if (!loan) throw missing('대여 기록');
    return loan;
  }
  function requireStatus(loan, status) {
    if (loan.status !== status) throw conflict('INVALID_STATE', '이미 처리되었거나 현재 상태에서는 할 수 없는 작업입니다.');
  }
  function requireNoOverdue(openLoans, now) {
    if (openLoans.some((loan) => isOverdue(loan, now))) {
      throw conflict('HAS_OVERDUE', '연체 중인 책이 있습니다. 먼저 반납해야 합니다.');
    }
  }

  // 대여 상태와 이력은 항상 함께 저장한다. 반드시 트랜잭션 안에서 부른다.
  function changeStatus(actor, loan, action, toStatus, now, { reason, ...dates } = {}) {
    const updated = repo.updateLoan(loan.id, { status: toStatus, ...dates });
    repo.addHistory({
      loanId: loan.id, actorId: actor.id, action, reason,
      fromStatus: loan.status, toStatus, createdAt: now.toISOString()
    });
    return view(updated, now);
  }

  return {
    request(actor, bookId) {
      if (actor.role !== 'STUDENT') throw forbidden();
      return inTransaction(db, () => {
        const now = clock();
        const book = repo.book(bookId);
        if (!book || !book.active) throw missing('책');

        const open = repo.openLoans(actor.id);
        if (open.some((loan) => loan.bookId === bookId)) {
          throw conflict('ALREADY_REQUESTED', '이미 신청했거나 대여 중인 책입니다.');
        }
        requireNoOverdue(open, now);
        if (open.length >= MAX_OPEN_LOANS) {
          throw conflict('LOAN_LIMIT', `신청과 대여를 합쳐 ${MAX_OPEN_LOANS}권까지만 가능합니다.`);
        }

        const loan = repo.insertLoan(bookId, actor.id, now.toISOString());
        repo.addHistory({
          loanId: loan.id, actorId: actor.id, action: 'REQUEST', toStatus: 'REQUESTED', createdAt: now.toISOString()
        });
        return view(loan, now);
      });
    },

    cancel(actor, loanId) {
      return inTransaction(db, () => {
        const loan = findLoan(loanId);
        if (loan.userId !== actor.id) throw forbidden();
        requireStatus(loan, 'REQUESTED');
        return changeStatus(actor, loan, 'CANCEL', 'CANCELLED', clock());
      });
    },

    // 남은 권수, 대여 상태, 이력 세 가지를 함께 바꾼다.
    approve(actor, loanId) {
      requireLibrarian(actor);
      return inTransaction(db, () => {
        const now = clock();
        const loan = findLoan(loanId);
        requireStatus(loan, 'REQUESTED');
        requireNoOverdue(repo.openLoans(loan.userId), now);
        if (repo.book(loan.bookId).availableCopies < 1) throw conflict('NO_STOCK', '남은 책이 없어 승인할 수 없습니다.');

        repo.changeAvailable(loan.bookId, -1);
        return changeStatus(actor, loan, 'APPROVE', 'BORROWED', now, {
          borrowedAt: now.toISOString(), dueAt: dueDate(now).toISOString()
        });
      });
    },

    reject(actor, loanId, reason) {
      requireLibrarian(actor);
      return inTransaction(db, () => {
        const loan = findLoan(loanId);
        requireStatus(loan, 'REQUESTED');
        return changeStatus(actor, loan, 'REJECT', 'REJECTED', clock(), { reason });
      });
    },

    returnBook(actor, loanId) {
      requireLibrarian(actor);
      return inTransaction(db, () => {
        const now = clock();
        const loan = findLoan(loanId);
        requireStatus(loan, 'BORROWED');
        repo.changeAvailable(loan.bookId, +1);
        return changeStatus(actor, loan, 'RETURN', 'RETURNED', now, { returnedAt: now.toISOString() });
      });
    },

    mine(actor) {
      return repo.loansOf(actor.id).map((loan) => view(loan));
    },
    list(actor, status) {
      requireLibrarian(actor);
      return repo.loans(status).map((loan) => view(loan));
    },
    history(actor, loanId) {
      const loan = findLoan(loanId);
      if (loan.userId !== actor.id && actor.role !== 'LIBRARIAN') throw forbidden();
      return repo.history(loanId);
    }
  };
}
