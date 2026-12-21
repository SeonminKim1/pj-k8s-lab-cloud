import { ErrorCode, type ErrorDetail } from '../errors/AppError';

/** 가입·로그인 폼의 입력란. 로그인은 `passwordConfirm`을 쓰지 않는다. */
export type AuthField = 'email' | 'password' | 'passwordConfirm';

/** 폼 입력값. */
export type AuthFormValues = Record<AuthField, string>;

/** 콘솔 검증에 걸린 첫 번째 필드와 그 에러. */
export type FieldError = {
  field: AuthField;
  error: ErrorDetail;
};

const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 128;

/** 문자 수를 코드 포인트로 센다(서버의 Python `len`과 같다). */
function countCodePoints(value: string): number {
  return Array.from(value).length;
}

/** 로그인 폼의 첫 번째 콘솔 검증 에러. 없으면 null. 형식 판정은 서버가 한다. */
export function findLoginError(values: AuthFormValues): FieldError | null {
  if (values.email.trim() === '') {
    return { field: 'email', error: ErrorCode.EMAIL_REQUIRED };
  }
  if (values.password === '') {
    return { field: 'password', error: ErrorCode.PASSWORD_REQUIRED };
  }
  return null;
}

/** 가입 폼의 첫 번째 콘솔 검증 에러. 없으면 null. 이메일 형식은 서버가 판정한다. */
export function findSignupError(values: AuthFormValues): FieldError | null {
  if (values.email.trim() === '') {
    return { field: 'email', error: ErrorCode.EMAIL_REQUIRED };
  }
  const length = countCodePoints(values.password);
  if (length < PASSWORD_MIN_LENGTH || length > PASSWORD_MAX_LENGTH) {
    return { field: 'password', error: ErrorCode.PASSWORD_LENGTH };
  }
  if (values.passwordConfirm !== values.password) {
    return { field: 'passwordConfirm', error: ErrorCode.PASSWORD_MISMATCH };
  }
  return null;
}
