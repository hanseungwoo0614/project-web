import jwt from 'jsonwebtoken';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { AppError, conflict } from './errors.js';

const issuer = 'library-loan';
const audience = 'library-web';

const hashPassword = (password, salt) => scryptSync(password, salt, 64);
const publicUser = (u) => ({ id: u.id, username: u.username, name: u.name, role: u.role });

// 비밀번호 원문은 저장하지 않는다. 사용자마다 다른 salt를 섞은 해시만 저장한다.
export function createUser(db, { username, name, password, role, now = new Date() }) {
  const salt = randomBytes(16).toString('hex');
  const { lastInsertRowid } = db
    .prepare('INSERT INTO users(username, name, role, salt, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(username, name, role, salt, hashPassword(password, salt).toString('hex'), now.toISOString());
  return { id: Number(lastInsertRowid), username, name, role };
}

export function createAuth(db, secret) {
  return {
    // 회원가입은 항상 학생이다. 사서 계정은 초기 데이터로만 만든다.
    signup({ username, name, password }) {
      try {
        return createUser(db, { username, name, password, role: 'STUDENT' });
      } catch (err) {
        if (/UNIQUE constraint failed: users.username/.test(err.message)) {
          throw conflict('USERNAME_TAKEN', '이미 사용 중인 아이디입니다.');
        }
        throw err;
      }
    },

    login({ username, password }) {
      const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
      if (!user || !timingSafeEqual(hashPassword(password, user.salt), Buffer.from(user.password_hash, 'hex'))) {
        throw new AppError(401, 'INVALID_CREDENTIALS', '아이디 또는 비밀번호가 올바르지 않습니다.');
      }
      const accessToken = jwt.sign({}, secret, {
        algorithm: 'HS256', subject: String(user.id), issuer, audience, expiresIn: '2h'
      });
      return { accessToken, user: publicUser(user) };
    },

    // 역할은 요청이나 토큰이 아니라 DB에서 다시 읽는다.
    requireLogin(req, _res, next) {
      const header = req.get('Authorization') || '';
      if (!header.startsWith('Bearer ')) throw new AppError(401, 'TOKEN_REQUIRED', '로그인이 필요합니다.');
      let payload;
      try {
        payload = jwt.verify(header.slice(7), secret, { algorithms: ['HS256'], issuer, audience });
      } catch {
        throw new AppError(401, 'INVALID_TOKEN', '로그인이 만료되었거나 올바르지 않습니다. 다시 로그인해 주세요.');
      }
      const user = db.prepare('SELECT * FROM users WHERE id = ?').get(Number(payload.sub));
      if (!user) throw new AppError(401, 'INVALID_TOKEN', '사용자를 확인할 수 없습니다. 다시 로그인해 주세요.');
      req.user = publicUser(user);
      next();
    }
  };
}
