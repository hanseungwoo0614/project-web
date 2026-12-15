// 사용자에게 이유를 알려 줄 수 있는 오류. 그 밖의 오류는 app.js에서 500으로 처리한다.
export class AppError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const badInput = (message = '요청 형식이 올바르지 않습니다.') => new AppError(400, 'BAD_INPUT', message);
export const forbidden = () => new AppError(403, 'FORBIDDEN', '이 작업을 수행할 권한이 없습니다.');
export const missing = (what) => new AppError(404, 'NOT_FOUND', `${what}을(를) 찾을 수 없습니다.`);
export const conflict = (code, message) => new AppError(409, code, message);
