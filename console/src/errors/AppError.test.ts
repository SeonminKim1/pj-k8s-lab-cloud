import { describe, expect, it } from 'vitest';
import {
  AppError,
  ErrorCode,
  errorDetailFromCode,
  isAppError,
} from './AppError';

describe('errorDetailFromCode', () => {
  it.each([
    ['unknown_error', ErrorCode.UNKNOWN_ERROR],
    ['auth_invalid_token', ErrorCode.AUTH_INVALID_TOKEN],
    ['user_invalid_credentials', ErrorCode.USER_INVALID_CREDENTIALS],
    ['user_invalid_email', ErrorCode.USER_INVALID_EMAIL],
    ['user_invalid_password', ErrorCode.USER_INVALID_PASSWORD],
    ['user_email_duplicated', ErrorCode.USER_EMAIL_DUPLICATED],
    ['auth_rate_limited', ErrorCode.AUTH_RATE_LIMITED],
    ['workspace_not_found', ErrorCode.WORKSPACE_NOT_FOUND],
    ['workspace_invalid_name', ErrorCode.WORKSPACE_INVALID_NAME],
    ['workspace_name_duplicated', ErrorCode.WORKSPACE_NAME_DUPLICATED],
    ['workspace_name_deleting', ErrorCode.WORKSPACE_NAME_DELETING],
    ['workspace_limit_exceeded', ErrorCode.WORKSPACE_LIMIT_EXCEEDED],
    ['tenant_not_ready', ErrorCode.TENANT_NOT_READY],
    ['invalid_parameter', ErrorCode.INVALID_PARAMETER],
  ])('서버 code %s를 같은 항목으로 바꾼다', (code, expected) => {
    expect(errorDetailFromCode(code)).toBe(expected);
  });

  it.each(['something_new', '', 'USER_INVALID_EMAIL'])(
    '모르는 code %s는 UNKNOWN_ERROR',
    (code) => {
      expect(errorDetailFromCode(code)).toBe(ErrorCode.UNKNOWN_ERROR);
    },
  );

  it.each([
    'network_error',
    'email_required',
    'password_required',
    'password_length',
    'password_mismatch',
    'signup_login_failed',
    'workspace_refresh_failed',
    'popup_blocked',
    'workspace_access_not_ready',
    'workspace_name_required',
  ])('콘솔 전용 code %s는 서버 응답으로 매핑하지 않는다', (code) => {
    expect(errorDetailFromCode(code)).toBe(ErrorCode.UNKNOWN_ERROR);
  });
});

describe('AppError', () => {
  it('항목의 code와 문구를 갖는다', () => {
    const error = new AppError(ErrorCode.PASSWORD_MISMATCH);
    expect(error.code).toBe('password_mismatch');
    expect(error.message).toBe(ErrorCode.PASSWORD_MISMATCH.message);
    expect(isAppError(error)).toBe(true);
    expect(isAppError(new Error('x'))).toBe(false);
  });
});
