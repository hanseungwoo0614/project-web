// 화면 코드. 버튼을 숨기는 것은 안내일 뿐이고, 권한과 규칙은 서버가 다시 검사한다.
const $ = (id) => document.getElementById(id);

const STATUS = { REQUESTED: '신청 중', BORROWED: '대여 중', RETURNED: '반납 완료', CANCELLED: '취소', REJECTED: '거절' };
const ACTION = { REQUEST: '대여 신청', CANCEL: '신청 취소', APPROVE: '승인', REJECT: '거절', RETURN: '반납 확인' };
const MAX_OPEN_LOANS = 3;

// 탭을 닫을 때까지 로그인을 유지한다.
let session = JSON.parse(sessionStorage.getItem('session') || 'null');
let loanFilter = 'REQUESTED';
let searchWord = '';

// ---- 공통 도구 ----
// 요소를 만든다. 글자는 HTML로 해석하지 않으므로 책 제목 등에 태그를 넣어도 실행되지 않는다.
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (key in node) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.filter((child) => child !== null && child !== false));
  return node;
}

async function api(method, path, body) {
  const headers = {};
  if (session) headers.Authorization = `Bearer ${session.accessToken}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res;
  try {
    res = await fetch(`/api${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new Error('서버에 연결할 수 없습니다. 잠시 후 다시 시도해 주세요.');
  }
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data;
  if (res.status === 401 && session) {
    setSession(null);
    location.hash = '#login';
  }
  throw new Error(data.message || '요청을 처리하지 못했습니다.');
}

function setSession(value) {
  session = value;
  if (value) sessionStorage.setItem('session', JSON.stringify(value));
  else sessionStorage.removeItem('session');
}

let toastTimer;
function toast(message, bad = false) {
  $('toast').textContent = message;
  $('toast').className = bad ? 'bad' : '';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').textContent = ''; }, 4000);
}

const formatDate = (iso) => new Date(iso).toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul', year: 'numeric', month: 'long', day: 'numeric' });
const formatTime = (iso) => new Date(iso).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', dateStyle: 'medium', timeStyle: 'short' });

// 요청하는 동안 버튼을 막고, 성공·실패와 관계없이 최신 상태로 다시 그린다.
function actionButton(label, className, run, done) {
  return el('button', {
    type: 'button', className,
    onclick: async (event) => {
      event.currentTarget.disabled = true;
      try {
        await run();
        toast(done);
      } catch (err) {
        toast(err.message, true);
      }
      render();
    }
  }, label);
}

// ---- 대화상자 ----
function openDialog(title, ...children) {
  $('dialog').setAttribute('aria-label', title);
  $('dialog').replaceChildren(el('h2', {}, title), ...children);
  $('dialog').showModal();
}
const closeButton = (label) => el('button', { type: 'button', onclick: () => $('dialog').close() }, label);

// 실패하면 입력한 내용을 남겨 두고 이유를 보여 준다.
function submitForm(children, buttons, onSubmit) {
  const error = el('p', { className: 'error', role: 'alert' });
  const form = el('form', {
    onsubmit: async (event) => {
      event.preventDefault();
      const submit = form.querySelector('[type=submit]');
      submit.disabled = true;
      error.textContent = '';
      try {
        await onSubmit(Object.fromEntries(new FormData(form)));
      } catch (err) {
        error.textContent = err.message;
      }
      submit.disabled = false;
    }
  }, ...children, error, ...buttons);
  return form;
}
function dialogForm({ title, children, submitLabel, submitClass = 'primary', done, run }) {
  openDialog(title, submitForm(children, [
    el('div', { className: 'actions' }, closeButton('닫기'), el('button', { type: 'submit', className: submitClass }, submitLabel))
  ], async (values) => {
    const result = await run(values);
    $('dialog').close();
    toast(typeof done === 'function' ? done(result) : done);
    render();
  }));
}

const field = (label, props, hint) => el('label', {}, label, hint ? el('span', { className: 'muted' }, hint) : null, el('input', { required: true, ...props }));

function bookDialog(book) {
  dialogForm({
    title: book ? '책 정보 수정' : '책 등록',
    submitLabel: book ? '저장' : '등록',
    done: book ? '책 정보를 저장했습니다.' : '책을 등록했습니다.',
    children: [
      field('제목', { name: 'title', maxLength: 100, value: book?.title ?? '' }),
      field('저자', { name: 'author', maxLength: 50, value: book?.author ?? '' }),
      field('전체 권수', { name: 'totalCopies', type: 'number', min: 1, max: 1000, value: book?.totalCopies ?? 1 },
        book && `현재 ${book.totalCopies - book.availableCopies}권 대여 중`)
    ],
    run: ({ title, author, totalCopies }) => {
      const input = { title, author, totalCopies: Number(totalCopies) };
      return book ? api('PUT', `/books/${book.id}`, input) : api('POST', '/books', input);
    }
  });
}
function deleteDialog(book) {
  dialogForm({
    title: '책 삭제',
    submitLabel: '삭제',
    submitClass: 'danger',
    children: [
      el('p', {}, `「${book.title}」을(를) 삭제할까요?`),
      el('p', { className: 'muted' }, '대여 기록이 있는 책은 기록을 남기기 위해 삭제 대신 숨김으로 바뀝니다.')
    ],
    done: ({ result }) => (result === 'DELETED' ? '책을 삭제했습니다.' : '대여 기록이 있어 숨김으로 바꿨습니다.'),
    run: () => api('DELETE', `/books/${book.id}`)
  });
}
function rejectDialog(loan) {
  dialogForm({
    title: '신청 거절',
    submitLabel: '거절',
    submitClass: 'danger',
    children: [
      el('p', {}, `${loan.userName} · ${loan.bookTitle}`),
      field('거절 사유', { name: 'reason', minLength: 2, maxLength: 200 }, '학생이 변경 이력에서 볼 수 있습니다.')
    ],
    done: '신청을 거절했습니다.',
    run: ({ reason }) => api('POST', `/loans/${loan.id}/reject`, { reason })
  });
}
async function historyDialog(loan) {
  try {
    const items = await api('GET', `/loans/${loan.id}/history`);
    openDialog('변경 이력',
      el('p', {}, loan.bookTitle),
      el('ol', { className: 'history' }, ...items.map((item) => el('li', {},
        el('strong', {}, ACTION[item.action]),
        el('div', { className: 'muted' }, `${item.actorName} · ${formatTime(item.createdAt)}`),
        item.reason ? el('div', {}, `사유: ${item.reason}`) : null))),
      el('div', { className: 'actions' }, closeButton('닫기')));
  } catch (err) {
    toast(err.message, true);
  }
}

// ---- 화면 조각 ----
const heading = (title, ...rest) => el('div', { className: 'head' }, el('h1', {}, title), ...rest);
const emptyBox = (message) => el('p', { className: 'empty' }, message);
const list = (items) => el('ul', { className: 'list' }, ...items);

function searchForm() {
  return el('form', {
    className: 'search', role: 'search',
    onsubmit: (event) => {
      event.preventDefault();
      searchWord = new FormData(event.currentTarget).get('q').trim();
      render();
    }
  }, el('input', { name: 'q', type: 'search', value: searchWord, maxLength: 100, placeholder: '제목이나 저자', 'aria-label': '책 검색' }),
  el('button', { type: 'submit' }, '검색'));
}
const searchQuery = () => (searchWord ? `?q=${encodeURIComponent(searchWord)}` : '');
const noBooks = () => emptyBox(searchWord ? `'${searchWord}'에 맞는 책이 없습니다.` : '등록된 책이 없습니다.');

function loanRow(loan, ...buttons) {
  const chip = loan.overdue ? ['OVERDUE', '연체'] : [loan.status, STATUS[loan.status]];
  const dates = [`신청 ${formatDate(loan.requestedAt)}`];
  if (loan.dueAt) dates.push(`반납 예정 ${formatDate(loan.dueAt)}`);
  if (loan.returnedAt) dates.push(`반납 ${formatDate(loan.returnedAt)}`);
  return el('li', {},
    el('div', { className: 'info' },
      el('div', { className: 'title' }, loan.bookTitle, el('span', { className: `chip ${chip[0]}` }, chip[1])),
      session.user.role === 'LIBRARIAN' ? el('div', {}, loan.userName) : null,
      el('div', { className: 'muted' }, dates.join(' · '))),
    el('div', { className: 'side' }, ...buttons,
      el('button', { type: 'button', onclick: () => historyDialog(loan) }, '이력')));
}

// ---- 화면 ----
const pages = {
  async books() {
    const student = session?.user.role === 'STUDENT';
    const [books, mine] = await Promise.all([api('GET', `/books${searchQuery()}`), student ? api('GET', '/loans/mine') : []]);
    const open = new Map(mine.filter((l) => ['REQUESTED', 'BORROWED'].includes(l.status)).map((l) => [l.bookId, l]));

    const button = (book) => {
      if (!session) return el('button', { type: 'button', onclick: () => { location.hash = '#login'; } }, '로그인 후 신청');
      if (!student) return null;
      const loan = open.get(book.id);
      if (loan) return el('button', { type: 'button', disabled: true }, STATUS[loan.status]);
      return actionButton('대여 신청', 'primary', () => api('POST', `/books/${book.id}/loans`, {}),
        '대여를 신청했습니다. 사서가 승인하면 빌릴 수 있습니다.');
    };
    return [
      heading('책 찾기', searchForm()),
      books.length ? list(books.map((book) => el('li', {},
        el('div', { className: 'info' }, el('div', { className: 'title' }, book.title), el('div', { className: 'muted' }, book.author)),
        el('div', { className: 'side' },
          el('span', { className: 'stock' }, book.availableCopies ? `${book.totalCopies}권 중 ${book.availableCopies}권 남음` : '모두 대여 중'),
          button(book))))) : noBooks()
    ];
  },

  async mine() {
    const loans = await api('GET', '/loans/mine');
    const openCount = loans.filter((l) => ['REQUESTED', 'BORROWED'].includes(l.status)).length;
    return [
      heading('내 대여', el('p', { className: 'muted' }, `신청·대여 ${openCount}권 / 최대 ${MAX_OPEN_LOANS}권`)),
      loans.some((l) => l.overdue) && el('p', { className: 'notice' }, '연체 중인 책이 있습니다. 반납하기 전에는 새로 빌릴 수 없습니다.'),
      loans.length ? list(loans.map((loan) => loanRow(loan, loan.status === 'REQUESTED' && actionButton('신청 취소', '',
        () => api('POST', `/loans/${loan.id}/cancel`, {}), '신청을 취소했습니다.')))) : emptyBox('아직 신청한 책이 없습니다. 책 찾기에서 신청해 보세요.')
    ].filter(Boolean);
  },

  async manage() {
    const all = await api('GET', '/loans');
    const filters = {
      REQUESTED: ['신청 중', (l) => l.status === 'REQUESTED'],
      BORROWED: ['대여 중', (l) => l.status === 'BORROWED'],
      OVERDUE: ['연체', (l) => l.overdue],
      ALL: ['전체', () => true]
    };
    const loans = all.filter(filters[loanFilter][1]);
    if (loanFilter === 'REQUESTED') loans.reverse(); // 먼저 신청한 순서로 처리
    return [
      heading('대여 관리'),
      el('div', { className: 'filters' }, ...Object.entries(filters).map(([key, [label, match]]) => el('button', {
        type: 'button', 'aria-pressed': String(key === loanFilter), onclick: () => { loanFilter = key; render(); }
      }, `${label} ${all.filter(match).length}`))),
      loans.length ? list(loans.map((loan) => loanRow(loan,
        loan.status === 'REQUESTED' && actionButton('승인', 'primary', () => api('POST', `/loans/${loan.id}/approve`, {}), '대여를 승인했습니다.'),
        loan.status === 'REQUESTED' && el('button', { type: 'button', className: 'danger', onclick: () => rejectDialog(loan) }, '거절'),
        loan.status === 'BORROWED' && actionButton('반납 확인', 'primary', () => api('POST', `/loans/${loan.id}/return`, {}), '반납을 확인했습니다.')
      ))) : emptyBox('해당하는 대여 기록이 없습니다.')
    ];
  },

  async catalog() {
    const books = await api('GET', `/admin/books${searchQuery()}`);
    return [
      heading('책 관리', searchForm(), el('button', { type: 'button', className: 'primary', onclick: () => bookDialog() }, '책 등록')),
      books.length ? list(books.map((book) => el('li', {},
        el('div', { className: 'info' },
          el('div', { className: 'title' }, book.title, !book.active && el('span', { className: 'chip' }, '숨김')),
          el('div', { className: 'muted' }, `${book.author} · 전체 ${book.totalCopies}권, 남은 책 ${book.availableCopies}권`)),
        el('div', { className: 'side' },
          el('button', { type: 'button', onclick: () => bookDialog(book) }, '수정'),
          book.active
            ? el('button', { type: 'button', className: 'danger', onclick: () => deleteDialog(book) }, '삭제')
            : actionButton('다시 공개', '', () => api('POST', `/books/${book.id}/activate`, {}), '책을 다시 공개했습니다.'))))) : noBooks()
    ];
  },

  login: () => authPage(false),
  signup: () => authPage(true)
};

function authPage(signup) {
  const form = submitForm([
    field('아이디', { name: 'username', autocomplete: 'username', maxLength: 20 }, signup && '영문 소문자, 숫자, 밑줄 4~20자'),
    signup && field('이름', { name: 'name', autocomplete: 'name', maxLength: 20 }),
    field('비밀번호', { name: 'password', type: 'password', maxLength: 100, autocomplete: signup ? 'new-password' : 'current-password' }, signup && '8자 이상')
  ], [el('button', { type: 'submit', className: 'primary' }, signup ? '가입하기' : '로그인')], async (values) => {
    if (signup) await api('POST', '/auth/signup', values);
    const { username, password } = values;
    setSession(await api('POST', '/auth/login', { username, password }));
    toast(`${session.user.name}님, 환영합니다.`);
    go(session.user.role === 'LIBRARIAN' ? 'manage' : 'books');
  });
  return [el('section', { className: 'auth' },
    el('h1', {}, signup ? '회원가입' : '로그인'),
    form,
    el('p', { className: 'muted' }, signup ? '이미 계정이 있나요? ' : '처음이신가요? ',
      el('a', { href: signup ? '#login' : '#signup' }, signup ? '로그인' : '회원가입')))];
}

// ---- 주소(#)에 맞는 화면 그리기 ----
function menu() {
  if (!session) return { books: '책 찾기' };
  if (session.user.role === 'LIBRARIAN') return { manage: '대여 관리', catalog: '책 관리' };
  return { books: '책 찾기', mine: '내 대여' };
}
function go(page) {
  if (location.hash === `#${page}`) render();
  else location.hash = `#${page}`;
}

let renderCount = 0;
async function render() {
  const allowed = menu();
  let page = location.hash.slice(1);
  if (!(page in allowed) && (session || !['login', 'signup'].includes(page))) page = Object.keys(allowed)[0];

  $('nav').replaceChildren(...Object.entries(allowed).map(([key, label]) =>
    el('a', { href: `#${key}`, ...(key === page ? { 'aria-current': 'page' } : {}) }, label)));
  $('account').replaceChildren(...(session
    ? [el('span', {}, `${session.user.name} (${session.user.role === 'LIBRARIAN' ? '사서' : '학생'})`),
      el('button', { type: 'button', onclick: () => { setSession(null); searchWord = ''; go('books'); } }, '로그아웃')]
    : [el('button', { type: 'button', onclick: () => go('login') }, '로그인')]));

  const current = ++renderCount;
  let content;
  try {
    content = await pages[page]();
  } catch (err) {
    content = [emptyBox(err.message), el('p', { className: 'actions' }, el('button', { type: 'button', onclick: render }, '다시 시도'))];
  }
  if (current === renderCount) $('main').replaceChildren(...content); // 늦게 도착한 이전 화면은 버린다
}

window.addEventListener('hashchange', render);
render();
