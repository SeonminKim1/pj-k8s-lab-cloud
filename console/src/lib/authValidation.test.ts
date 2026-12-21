import { describe, expect, it } from 'vitest';
import { ErrorCode } from '../errors/AppError';
import {
  findLoginError,
  findSignupError,
  type AuthFormValues,
} from './authValidation';

function values(overrides: Partial<AuthFormValues>): AuthFormValues {
  return {
    email: 'a@example.com',
    password: 'password1',
    passwordConfirm: 'password1',
    ...overrides,
  };
}

describe('findLoginError', () => {
  it('이메일·비밀번호가 있으면 null', () => {
    expect(
      findLoginError(values({ password: 'x', passwordConfirm: '' })),
    ).toBeNull();
  });

  it.each(['', '   '])('이메일이 %j이면 EMAIL_REQUIRED', (email) => {
    expect(findLoginError(values({ email }))).toEqual({
      field: 'email',
      error: ErrorCode.EMAIL_REQUIRED,
    });
  });

  it('비밀번호가 비면 PASSWORD_REQUIRED', () => {
    expect(findLoginError(values({ password: '' }))).toEqual({
      field: 'password',
      error: ErrorCode.PASSWORD_REQUIRED,
    });
  });

  it('공백만인 비밀번호는 서버가 판정한다', () => {
    expect(findLoginError(values({ password: ' ' }))).toBeNull();
  });

  it('이메일 형식은 검사하지 않는다', () => {
    expect(findLoginError(values({ email: 'not-an-email' }))).toBeNull();
  });

  it('둘 다 틀리면 위의 이메일 에러', () => {
    expect(findLoginError(values({ email: '', password: '' }))?.field).toBe(
      'email',
    );
  });
});

describe('findSignupError', () => {
  it('모두 맞으면 null', () => {
    expect(findSignupError(values({}))).toBeNull();
  });

  it('이메일 빈 값이면 EMAIL_REQUIRED', () => {
    expect(findSignupError(values({ email: ' ' }))).toEqual({
      field: 'email',
      error: ErrorCode.EMAIL_REQUIRED,
    });
  });

  it.each([
    ['7자', 'a'.repeat(7), true],
    ['8자', 'a'.repeat(8), false],
    ['128자', 'a'.repeat(128), false],
    ['129자', 'a'.repeat(129), true],
    // 이모지 하나는 UTF-16 두 단위지만 코드 포인트 하나다.
    ['이모지 8개(UTF-16 16단위)', '😀'.repeat(8), false],
    ['이모지 7개(UTF-16 14단위)', '😀'.repeat(7), true],
    ['이모지 128개', '😀'.repeat(128), false],
  ])('비밀번호 %s', (_, password, invalid) => {
    const result = findSignupError(
      values({ password, passwordConfirm: password }),
    );
    expect(result).toEqual(
      invalid ? { field: 'password', error: ErrorCode.PASSWORD_LENGTH } : null,
    );
  });

  it('확인이 다르면 PASSWORD_MISMATCH', () => {
    expect(findSignupError(values({ passwordConfirm: 'password2' }))).toEqual({
      field: 'passwordConfirm',
      error: ErrorCode.PASSWORD_MISMATCH,
    });
  });

  it('여러 필드가 틀리면 위에서부터 첫 번째', () => {
    expect(
      findSignupError(
        values({ email: '', password: 'a', passwordConfirm: 'b' }),
      )?.field,
    ).toBe('email');
    expect(
      findSignupError(values({ password: 'a', passwordConfirm: 'b' }))?.field,
    ).toBe('password');
  });
});
