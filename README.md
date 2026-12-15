# 도서 대여 서비스

학생이 도서관 책의 대여를 신청하고, 사서가 승인과 반납을 처리하는 웹서비스입니다. (웹서비스설계 Term Project)

- 배포 주소: http://s.jedutools.io:43052 (JCloud)
- 보고서: `docs/report.pdf`

## 주요 기능

| 사용자 | 기능 |
|---|---|
| 누구나 | 책 검색, 남은 권수 확인, 회원가입, 로그인 |
| 학생 | 대여 신청, 신청 취소, 내 대여와 반납 예정일·연체 확인 |
| 사서 | 신청 승인·거절, 반납 확인, 책 등록·수정·삭제 |

### 대여 상태

```mermaid
stateDiagram-v2
  state "신청 중" as REQUESTED
  state "대여 중" as BORROWED
  state "반납 완료" as RETURNED
  state "취소" as CANCELLED
  state "거절" as REJECTED
  [*] --> REQUESTED: 학생이 신청
  REQUESTED --> BORROWED: 사서가 승인
  REQUESTED --> REJECTED: 사서가 거절
  REQUESTED --> CANCELLED: 본인이 취소
  BORROWED --> RETURNED: 사서가 반납 확인
```

반납 완료, 취소, 거절된 기록은 더 이상 바꿀 수 없습니다.

### 업무 규칙

- 신청과 대여를 합쳐 한 사람당 3권까지 가능하고, 같은 책을 중복해서 신청할 수 없습니다.
- 대여 기간은 14일입니다. 반납 예정일(한국 시간)이 지나면 연체이고, 연체 중에는 새로 신청하거나 승인받을 수 없습니다.
- 남은 책이 없으면 승인할 수 없습니다.
- 빌려 간 권수보다 전체 권수를 적게 줄일 수 없습니다.
- 대여 기록이 있는 책은 이력을 남기기 위해 삭제하지 않고 숨깁니다. 신청 중이거나 대여 중이면 삭제할 수 없습니다.

모든 규칙은 서버에서 검사합니다. 승인과 반납은 대여 상태, 남은 권수, 변경 이력을 하나의 트랜잭션으로 저장합니다.

## 사용 기술

- Node.js 24, Express 5
- SQLite (Node.js 내장 `node:sqlite`)
- JWT 인증, scrypt 비밀번호 해시
- HTML, CSS, JavaScript (프레임워크 없음)
- 테스트: Node.js 내장 테스트 도구 (`node --test`)

## 설치와 실행

**Node.js 24**가 필요합니다. `node --version`으로 확인하세요. DB는 따로 설치하지 않아도 됩니다.

1. 패키지를 설치합니다.

   ```sh
   npm ci
   ```

2. 환경변수 파일을 만듭니다.

   ```sh
   cp .env.example .env
   ```

   `.env`를 열어 `JWT_SECRET`과 `SEED_PASSWORD`를 채웁니다. `JWT_SECRET`은 아래 명령으로 만들 수 있습니다.

   ```sh
   node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
   ```

3. 예시 데이터를 넣고 서버를 시작합니다.

   ```sh
   npm run db:seed
   npm start
   ```

4. http://127.0.0.1:3000 에 접속합니다. 서버는 Ctrl+C로 종료합니다.

### 환경변수

| 이름 | 필수 | 설명 |
|---|---|---|
| `JWT_SECRET` | 예 | 로그인 토큰 서명 키. 32자 이상의 무작위 문자열 |
| `SEED_PASSWORD` | 예시 데이터를 넣을 때 | 예시 계정의 공통 비밀번호. 8자 이상 |
| `HOST` | 아니요 | 서버 주소. 기본값 `127.0.0.1`, 외부 접속을 허용하려면 `0.0.0.0` |
| `PORT` | 아니요 | 포트. 기본값 `3000` |
| `DB_PATH` | 아니요 | SQLite 파일 위치. 기본값 `data/library.sqlite` |

`.env`는 저장소에 올리지 않습니다.

## DB 초기화와 예시 데이터

테이블은 서버를 시작하거나 예시 데이터를 넣을 때 자동으로 만들어집니다.

```sh
npm run db:seed    # 빈 DB에 예시 데이터 넣기
npm run db:reset   # 모든 데이터를 지우고 다시 넣기 (서버를 먼저 종료)
```

`db:reset`은 확인을 위해 `RESET`을 입력해야 실행됩니다.

예시 데이터는 책 6종과 아래 계정입니다. 비밀번호는 `.env`에 정한 `SEED_PASSWORD`입니다. 배포 서버의 비밀번호는 LMS 제출란에 적었습니다.

| 아이디 | 역할 | 용도 |
|---|---|---|
| `student1` | 학생 | 정상 대여 흐름 |
| `student2` | 학생 | 연체 중인 책이 있어 신청이 거절됨 |
| `librarian` | 사서 | 승인, 거절, 반납, 책 관리 |

회원가입으로 만든 계정은 항상 학생입니다.

## 기능 확인 순서

1. `student1`로 로그인해 책을 신청합니다. **내 대여**에서 '신청 중'을 확인합니다.
2. 로그아웃하고 `librarian`으로 로그인해 **대여 관리**에서 승인합니다.
3. **대여 중**을 눌러 반납 예정일을 확인하고 **반납 확인**을 누릅니다.
4. `student2`로 로그인해 책을 신청하면 연체 때문에 거절됩니다.

## 테스트

```sh
npm test
```

27개 테스트가 임시 DB에서 실행되므로 실제 데이터에는 영향이 없습니다.

| 파일 | 확인하는 내용 |
|---|---|
| `tests/auth.test.js` | 회원가입, 로그인, 비밀번호 해시, 위조 토큰 거절 |
| `tests/books.test.js` | 책 관리와 권한, 권수 변경, 삭제와 숨김 |
| `tests/loans.test.js` | 대여 흐름, 권한, 상태, 중복 요청, 한도, 연체, 실패 시 롤백 |
| `tests/concurrency.test.js` | 서버 2개가 마지막 1권을 동시에 승인할 때 한 건만 성공 |

## API

로그인이 필요한 요청에는 `Authorization: Bearer <토큰>` 헤더를 보냅니다. 실패하면 `{ "code": "...", "message": "이유" }`를 반환합니다.

| 메서드 | 주소 | 사용자 | 설명 |
|---|---|---|---|
| POST | `/api/auth/signup` | 누구나 | 회원가입 |
| POST | `/api/auth/login` | 누구나 | 로그인, 토큰 발급 |
| GET | `/api/books?q=` | 누구나 | 책 검색 |
| GET | `/api/me` | 로그인 | 내 정보 |
| POST | `/api/books/:id/loans` | 학생 | 대여 신청 |
| GET | `/api/loans/mine` | 로그인 | 내 대여 목록 |
| POST | `/api/loans/:id/cancel` | 신청한 본인 | 신청 취소 |
| GET | `/api/loans/:id/history` | 본인, 사서 | 변경 이력 |
| GET | `/api/loans?status=` | 사서 | 전체 대여 목록 |
| POST | `/api/loans/:id/approve` | 사서 | 승인 |
| POST | `/api/loans/:id/reject` | 사서 | 거절 (`reason` 필요) |
| POST | `/api/loans/:id/return` | 사서 | 반납 확인 |
| GET | `/api/admin/books?q=` | 사서 | 숨긴 책을 포함한 목록 |
| POST | `/api/books` | 사서 | 책 등록 |
| PUT | `/api/books/:id` | 사서 | 책 수정 |
| DELETE | `/api/books/:id` | 사서 | 책 삭제 또는 숨김 |
| POST | `/api/books/:id/activate` | 사서 | 숨긴 책 다시 공개 |

## 파일 구조

```
src/
  server.js         서버 시작, 환경변수 확인
  app.js            API 주소, 입력 검사, 오류 응답
  auth.js           회원가입, 로그인, 토큰 확인
  loan-service.js   대여 규칙과 상태 변경
  book-service.js   책 관리 규칙
  repository.js     SQL
  db.js             테이블, 트랜잭션
  seed.js           예시 데이터
  errors.js         오류 종류
public/             화면
scripts/            DB 초기화 명령
tests/              자동화 테스트
```

## JCloud 배포

Ubuntu 24.04 인스턴스에서 실행합니다. JCloud가 인스턴스의 3000번 포트를 외부 43052번 포트로 연결합니다.

1. 서버에 Node.js 24를 설치하고 코드를 `/opt/library-loan`에 둡니다.
2. 위 설치 순서대로 준비하되 `.env`에 `HOST=0.0.0.0`을 설정합니다.
3. systemd 서비스로 등록해 오류로 종료되거나 서버가 재부팅돼도 다시 실행되게 합니다. 서비스는 관리자 권한이 없는 전용 계정으로 실행합니다.

서버 상태와 로그는 다음 명령으로 확인합니다.

```sh
systemctl status library-loan
sudo journalctl -u library-loan -n 50
```

## 알려진 제한

- HTTPS가 아닌 HTTP로 접속하므로 평소 쓰는 비밀번호로 가입하지 마세요.
- 로그인 시도 횟수를 제한하지 않습니다.
- 비밀번호 변경, 대여 연장, 예약 순번, 알림 기능은 없습니다.
- SQLite 파일 하나를 사용하므로 서버 한 대에서 운영하는 규모에 맞습니다.
