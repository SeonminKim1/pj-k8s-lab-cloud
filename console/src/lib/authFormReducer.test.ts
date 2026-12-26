import { describe, expect, it } from 'vitest';
import { ErrorCode } from '../errors/AppError';
import {
  authFormReducer,
  createAuthFormState,
  type AuthFormState,
} from './authFormReducer';

function state(overrides: Partial<AuthFormState> = {}): AuthFormState {
  return { ...createAuthFormState(), ...overrides };
}

const emailError = { field: 'email' as const, error: ErrorCode.EMAIL_REQUIRED };

describe('createAuthFormState', () => {
  it('받은 이메일과 안내로 시작한다', () => {
    const s = createAuthFormState({
      email: 'a@example.com',
      notice: ErrorCode.SIGNUP_LOGIN_FAILED,
    });
    expect(s.values).toEqual({
      email: 'a@example.com',
      password: '',
      passwordConfirm: '',
    });
    expect(s.notice).toBe(ErrorCode.SIGNUP_LOGIN_FAILED);
    expect(s.submitting).toBe(false);
  });
});

describe('authFormReducer', () => {
  it('고친 필드의 에러와 폼 에러를 지운다', () => {
    const s = authFormReducer(
      state({ fieldError: emailError, formError: ErrorCode.NETWORK_ERROR }),
      {
        type: 'edit',
        field: 'email',
        value: 'a',
      },
    );
    expect(s.values.email).toBe('a');
    expect(s.fieldError).toBeNull();
    expect(s.formError).toBeNull();
  });

  it('다른 필드를 고치면 필드 에러는 남고 폼 에러는 지운다', () => {
    const s = authFormReducer(
      state({ fieldError: emailError, formError: ErrorCode.NETWORK_ERROR }),
      {
        type: 'edit',
        field: 'password',
        value: 'a',
      },
    );
    expect(s.fieldError).toBe(emailError);
    expect(s.formError).toBeNull();
  });

  it('고쳐도 안내는 남는다(제출하면 사라진다)', () => {
    const s = authFormReducer(state({ notice: ErrorCode.AUTH_INVALID_TOKEN }), {
      type: 'edit',
      field: 'email',
      value: 'a',
    });
    expect(s.notice).toBe(ErrorCode.AUTH_INVALID_TOKEN);
  });

  it('제출하면 에러와 안내를 지우고 처리 중이 된다', () => {
    const s = authFormReducer(
      state({
        fieldError: emailError,
        formError: ErrorCode.NETWORK_ERROR,
        notice: ErrorCode.AUTH_INVALID_TOKEN,
      }),
      { type: 'submit' },
    );
    expect(s).toMatchObject({
      fieldError: null,
      formError: null,
      notice: null,
      submitting: true,
    });
  });

  it('검증 실패도 안내를 지우고 그 필드로 초점을 요청한다', () => {
    const s = authFormReducer(
      state({
        notice: ErrorCode.AUTH_INVALID_TOKEN,
        formError: ErrorCode.NETWORK_ERROR,
      }),
      {
        type: 'fieldInvalid',
        fieldError: emailError,
      },
    );
    expect(s).toMatchObject({
      fieldError: emailError,
      formError: null,
      notice: null,
      submitting: false,
    });
    expect(s.focus?.field).toBe('email');
  });

  it('같은 필드로 다시 초점을 요청하면 seq가 오른다', () => {
    const first = authFormReducer(state(), {
      type: 'fieldInvalid',
      fieldError: emailError,
    });
    const second = authFormReducer(first, {
      type: 'fieldInvalid',
      fieldError: emailError,
    });
    expect(second.focus?.seq).toBe((first.focus?.seq ?? 0) + 1);
  });

  it.each([
    { type: 'submit' as const },
    { type: 'edit' as const, field: 'email' as const, value: 'b' },
    { type: 'fieldInvalid' as const, fieldError: emailError },
  ])('처리 중에는 $type을 무시한다', (action) => {
    const submitting = state({ submitting: true });
    expect(authFormReducer(submitting, action)).toBe(submitting);
  });

  it('실패하면 처리 중을 풀고 폼 에러를 보이며 입력은 그대로다', () => {
    const s = authFormReducer(
      state({
        submitting: true,
        values: { email: 'a', password: 'p', passwordConfirm: 'p' },
      }),
      { type: 'failed', error: ErrorCode.NETWORK_ERROR },
    );
    expect(s).toMatchObject({
      submitting: false,
      formError: ErrorCode.NETWORK_ERROR,
    });
    expect(s.values.password).toBe('p');
    expect(s.focus).toBeNull();
  });

  it('clearPassword면 비밀번호를 비우고 초점을 옮기며 폼 에러는 남는다', () => {
    const s = authFormReducer(
      state({
        submitting: true,
        values: { email: 'a', password: 'p', passwordConfirm: '' },
      }),
      {
        type: 'failed',
        error: ErrorCode.USER_INVALID_CREDENTIALS,
        clearPassword: true,
      },
    );
    expect(s.values.password).toBe('');
    expect(s.formError).toBe(ErrorCode.USER_INVALID_CREDENTIALS);
    expect(s.focus?.field).toBe('password');
  });
});

describe('authFormReducer 시작한 쪽(046)', () => {
  it.each([
    [{ type: 'submit' as const }, 'form'],
    [{ type: 'submit' as const, via: 'form' as const }, 'form'],
    [{ type: 'submit' as const, via: 'alternate' as const }, 'alternate'],
  ])('%o이면 pendingVia가 %s다', (action, via) => {
    const s = authFormReducer(state(), action);
    expect(s).toMatchObject({ submitting: true, pendingVia: via });
  });

  it('처리 중이면 다른 쪽의 시작도 무시한다', () => {
    const pending = authFormReducer(state(), {
      type: 'submit',
      via: 'alternate',
    });
    expect(authFormReducer(pending, { type: 'submit' })).toBe(pending);
  });

  it.each([false, true])(
    '실패하면(clearPassword %s) pendingVia가 null이다',
    (clearPassword) => {
      const pending = authFormReducer(state(), {
        type: 'submit',
        via: 'alternate',
      });
      const s = authFormReducer(pending, {
        type: 'failed',
        error: ErrorCode.NETWORK_ERROR,
        clearPassword,
      });
      expect(s).toMatchObject({ submitting: false, pendingVia: null });
    },
  );
});
