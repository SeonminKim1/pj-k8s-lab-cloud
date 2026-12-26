import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { login, signup } from '../data/authRepository';
import { sessionRepository } from '../data/sessionRepository';
import { AppError, ErrorCode } from '../errors/AppError';
import { createRouterHarness } from '../test/routerHarness';
import { useSignupForm } from './useSignupForm';

vi.mock('../data/authRepository', () => ({ login: vi.fn(), signup: vi.fn() }));
vi.mock('../data/sessionRepository', () => ({
  sessionRepository: { read: vi.fn(), save: vi.fn(), clear: vi.fn() },
}));

const signupMock = vi.mocked(signup);
const loginMock = vi.mocked(login);
const saveMock = vi.mocked(sessionRepository.save);
const NOW = 1_800_000_000_000;
const credentials = { email: 'a@example.com', password: 'password1' };

function setup() {
  const harness = createRouterHarness({
    path: '/signup',
    initialEntry: '/signup',
  });
  const hook = renderHook(() => useSignupForm(), { wrapper: harness.wrapper });
  return { ...harness, ...hook };
}

function fill(
  result: { current: ReturnType<typeof useSignupForm> },
  values: { email?: string; password?: string; passwordConfirm?: string } = {},
): void {
  const { email = credentials.email, password = credentials.password } = values;
  const passwordConfirm = values.passwordConfirm ?? password;
  act(() => result.current.edit('email', email));
  act(() => result.current.edit('password', password));
  act(() => result.current.edit('passwordConfirm', passwordConfirm));
}

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(NOW);
});

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
});

describe('useSignupForm 콘솔 검증', () => {
  it.each([
    [{ email: ' ' }, 'email', ErrorCode.EMAIL_REQUIRED],
    [{ password: 'short' }, 'password', ErrorCode.PASSWORD_LENGTH],
    [{ password: 'a'.repeat(129) }, 'password', ErrorCode.PASSWORD_LENGTH],
    [
      { passwordConfirm: 'password2' },
      'passwordConfirm',
      ErrorCode.PASSWORD_MISMATCH,
    ],
  ])('%j이면 %s 필드 에러이고 요청하지 않는다', (values, field, error) => {
    const { result } = setup();
    fill(result, values);
    act(() => result.current.submit());
    expect(result.current.state.fieldError).toEqual({ field, error });
    expect(result.current.state.focus?.field).toBe(field);
    expect(signupMock).not.toHaveBeenCalled();
  });
});

describe('useSignupForm 제출', () => {
  it('가입하고 같은 값으로 로그인해 토큰을 저장하고 /로 간다', async () => {
    signupMock.mockResolvedValue();
    loginMock.mockResolvedValue({ accessToken: 'tok', expiresIn: 3600 });
    const { result, lastLocation } = setup();
    fill(result);
    act(() => result.current.submit());
    await waitFor(() => expect(lastLocation()?.path).toBe('/'));
    expect(signupMock).toHaveBeenCalledWith(
      credentials,
      expect.any(AbortSignal),
    );
    expect(loginMock).toHaveBeenCalledWith(
      credentials,
      expect.any(AbortSignal),
    );
    expect(saveMock).toHaveBeenCalledWith({
      accessToken: 'tok',
      expiresAt: NOW + 3_600_000,
    });
  });

  it('중복 이메일이면 폼 에러와 로그인 링크를 보이고 입력은 그대로다', async () => {
    signupMock.mockRejectedValue(new AppError(ErrorCode.USER_EMAIL_DUPLICATED));
    const { result } = setup();
    fill(result);
    act(() => result.current.submit());
    await waitFor(() =>
      expect(result.current.state.formError).toEqual(
        ErrorCode.USER_EMAIL_DUPLICATED,
      ),
    );
    expect(result.current.showLoginLink).toBe(true);
    expect(result.current.state.values.password).toBe(credentials.password);
    expect(loginMock).not.toHaveBeenCalled();
  });

  it.each([
    ErrorCode.USER_INVALID_EMAIL,
    ErrorCode.USER_INVALID_PASSWORD,
    ErrorCode.NETWORK_ERROR,
    ErrorCode.UNKNOWN_ERROR,
    ErrorCode.AUTH_RATE_LIMITED,
  ])('가입이 $code면 폼 에러이고 로그인 링크는 없다', async (detail) => {
    signupMock.mockRejectedValue(new AppError(detail));
    const { result } = setup();
    fill(result);
    act(() => result.current.submit());
    await waitFor(() => expect(result.current.state.formError).toEqual(detail));
    expect(result.current.showLoginLink).toBe(false);
    expect(result.current.state.values.password).toBe(credentials.password);
    expect(loginMock).not.toHaveBeenCalled();
  });

  it('가입은 됐는데 로그인이 실패하면 이메일만 넘겨 로그인 화면으로 간다', async () => {
    signupMock.mockResolvedValue();
    loginMock.mockRejectedValue(new AppError(ErrorCode.NETWORK_ERROR));
    const { result, lastLocation } = setup();
    fill(result);
    act(() => result.current.submit());
    await waitFor(() => expect(lastLocation()?.path).toBe('/login'));
    expect(lastLocation()?.state).toEqual({
      notice: 'signup_login_failed',
      email: credentials.email,
    });
    expect(saveMock).not.toHaveBeenCalled();
  });

  it('처리 중에 다시 제출해도 가입 요청은 한 번이다', () => {
    signupMock.mockReturnValue(new Promise(() => {}));
    const { result } = setup();
    fill(result);
    act(() => {
      result.current.submit();
      result.current.submit();
    });
    expect(signupMock).toHaveBeenCalledTimes(1);
  });

  it('가입 중 언마운트하면 취소하고 로그인으로 넘어가지 않는다', async () => {
    let resolve: () => void = () => {};
    signupMock.mockReturnValue(new Promise<void>((r) => (resolve = r)));
    const { result, unmount } = setup();
    fill(result);
    act(() => result.current.submit());
    const signal = signupMock.mock.calls[0][1];
    unmount();
    expect(signal?.aborted).toBe(true);
    await act(async () => resolve());
    expect(loginMock).not.toHaveBeenCalled();
  });

  it('자동 로그인 중 언마운트하면 저장·이동하지 않는다', async () => {
    signupMock.mockResolvedValue();
    let resolve: (value: {
      accessToken: string;
      expiresIn: number;
    }) => void = () => {};
    loginMock.mockReturnValue(new Promise((r) => (resolve = r)));
    const { result, unmount, onLocation } = setup();
    fill(result);
    act(() => result.current.submit());
    await waitFor(() => expect(loginMock).toHaveBeenCalled());
    const seen = onLocation.mock.calls.length;
    unmount();
    await act(async () => resolve({ accessToken: 'tok', expiresIn: 3600 }));
    expect(saveMock).not.toHaveBeenCalled();
    expect(onLocation.mock.calls.length).toBe(seen);
  });
});
