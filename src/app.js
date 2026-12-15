import express from 'express';
import { fileURLToPath } from 'node:url';
import { createAuth } from './auth.js';
import { createRepository } from './repository.js';
import { createBookService } from './book-service.js';
import { createLoanService } from './loan-service.js';
import { AppError, badInput, missing } from './errors.js';

const LOAN_STATUSES = ['REQUESTED', 'BORROWED', 'RETURNED', 'CANCELLED', 'REJECTED'];

// ---- 입력 형식 검사 ----
function positiveId(value) {
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) throw badInput('번호가 올바르지 않습니다.');
  return Number(value);
}
// 정해진 항목만 받는다. role 같은 다른 항목을 끼워 넣으면 거절한다.
function fields(body, names) {
  const input = body ?? {};
  if (typeof input !== 'object' || Array.isArray(input)) throw badInput();
  if (Object.keys(input).some((key) => !names.includes(key))) throw badInput('허용하지 않는 입력 항목이 있습니다.');
  return input;
}
function text(value, label, min, max) {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (trimmed.length < min || trimmed.length > max) throw badInput(`${label}은(는) ${min}~${max}자로 입력해 주세요.`);
  return trimmed;
}
function password(value) {
  if (typeof value !== 'string' || value.length < 8 || value.length > 100) {
    throw badInput('비밀번호는 8~100자로 입력해 주세요.');
  }
  return value;
}
function signupInput(body) {
  const b = fields(body, ['username', 'name', 'password']);
  if (typeof b.username !== 'string' || !/^[a-z0-9_]{4,20}$/.test(b.username)) {
    throw badInput('아이디는 영문 소문자, 숫자, 밑줄로 4~20자를 입력해 주세요.');
  }
  return { username: b.username, name: text(b.name, '이름', 1, 20), password: password(b.password) };
}
function loginInput(body) {
  const b = fields(body, ['username', 'password']);
  // 로그인에서는 길이 규칙을 알려 줄 필요가 없으므로 빈 값과 너무 긴 값만 막는다.
  if (typeof b.password !== 'string' || !b.password || b.password.length > 100) throw badInput('비밀번호를 입력해 주세요.');
  return { username: text(b.username, '아이디', 1, 20), password: b.password };
}
function bookInput(body) {
  const b = fields(body, ['title', 'author', 'totalCopies']);
  if (!Number.isInteger(b.totalCopies) || b.totalCopies < 1 || b.totalCopies > 1000) {
    throw badInput('권수는 1~1000 사이의 정수로 입력해 주세요.');
  }
  return { title: text(b.title, '제목', 1, 100), author: text(b.author, '저자', 1, 50), totalCopies: b.totalCopies };
}
function searchText(value) {
  if (value === undefined) return '';
  if (typeof value !== 'string' || value.length > 100) throw badInput('검색어가 올바르지 않습니다.');
  return value.trim();
}
function loanStatus(value) {
  if (value === undefined) return null;
  if (!LOAN_STATUSES.includes(value)) throw badInput('대여 상태가 올바르지 않습니다.');
  return value;
}

export function createApp({ db, secret, clock }) {
  const app = express();
  const repo = createRepository(db);
  const auth = createAuth(db, secret);
  const books = createBookService(repo);
  const loans = createLoanService(repo, clock);

  app.disable('x-powered-by');
  app.use(express.json({ limit: '8kb' }));
  app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });

  // ---- 로그인 없이 사용 ----
  app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
  app.post('/api/auth/signup', (req, res) => res.status(201).json(auth.signup(signupInput(req.body))));
  app.post('/api/auth/login', (req, res) => res.json(auth.login(loginInput(req.body))));
  app.get('/api/books', (req, res) => res.json(repo.books({ q: searchText(req.query.q) })));

  // ---- 여기부터 로그인 필요 ----
  app.use('/api', auth.requireLogin);
  app.get('/api/me', (req, res) => res.json(req.user));

  app.get('/api/admin/books', (req, res) => res.json(books.listAll(req.user, searchText(req.query.q))));
  app.post('/api/books', (req, res) => res.status(201).json(books.create(req.user, bookInput(req.body))));
  app.put('/api/books/:id', (req, res) => res.json(books.update(req.user, positiveId(req.params.id), bookInput(req.body))));
  app.delete('/api/books/:id', (req, res) => res.json(books.remove(req.user, positiveId(req.params.id))));
  app.post('/api/books/:id/activate', (req, res) => {
    fields(req.body, []);
    res.json(books.activate(req.user, positiveId(req.params.id)));
  });

  app.post('/api/books/:id/loans', (req, res) => {
    fields(req.body, []);
    res.status(201).json(loans.request(req.user, positiveId(req.params.id)));
  });
  app.get('/api/loans/mine', (req, res) => res.json(loans.mine(req.user)));
  app.get('/api/loans', (req, res) => res.json(loans.list(req.user, loanStatus(req.query.status))));
  app.get('/api/loans/:id/history', (req, res) => res.json(loans.history(req.user, positiveId(req.params.id))));
  app.post('/api/loans/:id/cancel', (req, res) => {
    fields(req.body, []);
    res.json(loans.cancel(req.user, positiveId(req.params.id)));
  });
  app.post('/api/loans/:id/approve', (req, res) => {
    fields(req.body, []);
    res.json(loans.approve(req.user, positiveId(req.params.id)));
  });
  app.post('/api/loans/:id/reject', (req, res) => {
    const { reason } = fields(req.body, ['reason']);
    res.json(loans.reject(req.user, positiveId(req.params.id), text(reason, '거절 사유', 2, 200)));
  });
  app.post('/api/loans/:id/return', (req, res) => {
    fields(req.body, []);
    res.json(loans.returnBook(req.user, positiveId(req.params.id)));
  });

  app.use('/api', () => { throw missing('API'); });
  app.use(express.static(fileURLToPath(new URL('../public', import.meta.url))));

  // ---- 오류 응답 ----
  app.use((err, _req, res, _next) => {
    let error = err;
    if (!(err instanceof AppError)) {
      if (err.status >= 400 && err.status < 500) {
        error = badInput(); // 깨진 JSON, 너무 큰 본문 등
      } else {
        console.error(err); // 자세한 원인은 서버 로그에만 남긴다.
        error = new AppError(500, 'INTERNAL_ERROR', '서버에서 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.');
      }
    }
    res.status(error.status).json({ code: error.code, message: error.message });
  });
  return app;
}
