import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { login, trialLogin } from '../data/authRepository';
import { sessionRepository } from '../data/sessionRepository';
import { AppError, ErrorCode } from '../errors/AppError';
import { createRouterHarness } from '../test/routerHarness';
import { useLoginForm } from './useLoginForm';

vi.mock('../data/authRepository', () => ({
  login: vi.fn(),
  trialLogin: vi.fn(),
}));
vi.mock('../data/sessionRepository', () => ({
  sessionRepository: { read: vi.fn(), save: vi.fn(), clear: vi.fn() },
}));

const loginMock = vi.mocked(login);
const trialMock = vi.mocked(trialLogin);
const saveMock = vi.mocked(sessionRepository.save);
const NOW = 1_800_000_000_000;

function setup(state?: unknown) {
  const harness = createRouterHarness({
    path: '/login',
    initialEntry: { pathname: '/login', state },
  });
  const hook = renderHook(() => useLoginForm(), { wrapper: harness.wrapper });
  return { ...harness, ...hook };
}

function fill(
  result: { current: ReturnType<typeof useLoginForm> },
  email: string,
  password: string,
): void {
  act(() => result.current.edit('email', email));
  act(() => result.current.edit('password', password));
}

/** ref에 실제 입력란을 붙여 초점 이동을 확인한다. */
function attachInputs(result: { current: ReturnType<typeof useLoginForm> }) {
  const email = document.createElement('input');
  const password = document.createElement('input');
  document.body.append(email, password);
  result.current.refs.email.current = email;
  result.current.refs.password.current = password;
  return { email, password };
}

beforeEach(() => {
  vi.spyOn(Date, 'now').mockReturnValue(NOW);
});

afterEach(() => {
  vi.clearAllMocks();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('useLoginForm 콘솔 검증', () => {
  it.each([
    ['', 'pw', 'email', ErrorCode.EMAIL_REQUIRED],
    ['a@example.com', '', 'password', ErrorCode.PASSWORD_REQUIRED],
  ])(
    '이메일 %j·비밀번호 %j면 %s 필드 에러, 요청 없음, 초점 이동',
    (email, password, field, error) => {
      const { result } = setup();
      const inputs = attachInputs(result);
      fill(result, email, password);
      act(() => result.current.submit());
      expect(result.current.state.fieldError).toEqual({ field, error });
      expect(loginMock).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(
        field === 'email' ? inputs.email : inputs.password,
      );
    },
  );
});

describe('useLoginForm 제출', () => {
  it('성공하면 토큰을 저장하고 /로 간다', async () => {
    loginMock.mockResolvedValue({ accessToken: 'tok', expiresIn: 3600 });
    const { result, lastLocation } = setup();
    fill(result, 'a@example.com', 'password1');
    act(() => result.current.submit());
    expect(result.current.state.submitting).toBe(true);
    await waitFor(() => expect(lastLocation()?.path).toBe('/'));
    expect(loginMock).toHaveBeenCalledWith(
      { email: 'a@example.com', password: 'password1' },
      expect.any(AbortSignal),
    );
    expect(saveMock).toHaveBeenCalledWith({
      accessToken: 'tok',
      expiresAt: NOW + 3_600_000,
    });
  });

  it('받은 from을 history state를 지운 뒤에도 기억해 성공하면 그리로 간다', async () => {
    loginMock.mockResolvedValue({ accessToken: 'tok', expiresIn: 3600 });
    const { result, lastLocation } = setup({
      from: '/usage?month=2026-12',
      notice: 'session_expired',
    });
    await waitFor(() =>
      expect(lastLocation()).toEqual({ path: '/login', state: null }),
    );
    fill(result, 'a@example.com', 'password1');
    act(() => result.current.submit());
    await waitFor(() =>
      expect(lastLocation()?.path).toBe('/usage?month=2026-12'),
    );
  });

  it('위험한 from이면 /로 간다', async () => {
    loginMock.mockResolvedValue({ accessToken: 'tok', expiresIn: 3600 });
    const { result, lastLocation } = setup({ from: '//evil.example' });
    fill(result, 'a@example.com', 'password1');
    act(() => result.current.submit());
    await waitFor(() => expect(lastLocation()?.path).toBe('/'));
  });

  it('로그인 실패면 폼 에러, 비밀번호를 비우고 초점을 옮긴다. 이메일을 고치면 에러가 지워진다', async () => {
    loginMock.mockRejectedValue(
      new AppError(ErrorCode.USER_INVALID_CREDENTIALS),
    );
    const { result } = setup();
    const inputs = attachInputs(result);
    fill(result, 'a@example.com', 'wrong');
    act(() => result.current.submit());
    await waitFor(() =>
      expect(result.current.state.formError).toEqual(
        ErrorCode.USER_INVALID_CREDENTIALS,
      ),
    );
    expect(result.current.state.values).toMatchObject({
      email: 'a@example.com',
      password: '',
    });
    expect(result.current.state.submitting).toBe(false);
    expect(document.activeElement).toBe(inputs.password);
    act(() => result.current.edit('email', 'b@example.com'));
    expect(result.current.state.formError).toBeNull();
  });

  it.each([
    ErrorCode.USER_INVALID_EMAIL,
    ErrorCode.USER_INVALID_PASSWORD,
    ErrorCode.NETWORK_ERROR,
    ErrorCode.UNKNOWN_ERROR,
  ])('$code면 폼 에러이고 입력은 그대로다', async (detail) => {
    loginMock.mockRejectedValue(new AppError(detail));
    const { result } = setup();
    fill(result, 'a@example.com', 'password1');
    act(() => result.current.submit());
    await waitFor(() => expect(result.current.state.formError).toEqual(detail));
    expect(result.current.state.values.password).toBe('password1');
    expect(saveMock).not.toHaveBeenCalled();
  });

  it('입력과 제출이 한 작업 안에서 일어나도 바뀐 값으로 검증·요청한다', () => {
    loginMock.mockReturnValue(new Promise(() => {}));
    const { result } = setup();
    act(() => {
      result.current.edit('email', 'a@example.com');
      result.current.edit('password', 'password1');
      result.current.submit();
    });
    expect(result.current.state.fieldError).toBeNull();
    expect(loginMock).toHaveBeenCalledWith(
      { email: 'a@example.com', password: 'password1' },
      expect.any(AbortSignal),
    );
  });

  it('AppError가 아닌 예외는 UNKNOWN_ERROR 폼 에러다', async () => {
    loginMock.mockResolvedValue({ accessToken: 'tok', expiresIn: 3600 });
    saveMock.mockImplementationOnce(() => {
      throw new Error('boom');
    });
    const { result } = setup();
    fill(result, 'a@example.com', 'password1');
    act(() => result.current.submit());
    await waitFor(() =>
      expect(result.current.state.formError).toEqual(ErrorCode.UNKNOWN_ERROR),
    );
  });

  it('처리 중에 다시 제출해도 요청은 한 번이다', () => {
    loginMock.mockReturnValue(new Promise(() => {}));
    const { result } = setup();
    fill(result, 'a@example.com', 'password1');
    act(() => {
      result.current.submit();
      result.current.submit();
    });
    act(() => result.current.submit());
    expect(loginMock).toHaveBeenCalledTimes(1);
  });

  it('실패한 뒤에는 다시 제출할 수 있다', async () => {
    loginMock.mockRejectedValueOnce(new AppError(ErrorCode.NETWORK_ERROR));
    loginMock.mockReturnValueOnce(new Promise(() => {}));
    const { result } = setup();
    fill(result, 'a@example.com', 'password1');
    act(() => result.current.submit());
    await waitFor(() => expect(result.current.state.formError).not.toBeNull());
    act(() => result.current.submit());
    expect(loginMock).toHaveBeenCalledTimes(2);
  });

  it('언마운트하면 요청을 취소하고 늦게 온 성공은 저장·이동하지 않는다', async () => {
    let resolve: (value: {
      accessToken: string;
      expiresIn: number;
    }) => void = () => {};
    loginMock.mockReturnValue(new Promise((r) => (resolve = r)));
    const { result, unmount, onLocation } = setup();
    fill(result, 'a@example.com', 'password1');
    act(() => result.current.submit());
    const signal = loginMock.mock.calls[0][1];
    const seen = onLocation.mock.calls.length;
    unmount();
    expect(signal?.aborted).toBe(true);
    await act(async () => resolve({ accessToken: 'tok', expiresIn: 3600 }));
    expect(saveMock).not.toHaveBeenCalled();
    expect(onLocation.mock.calls.length).toBe(seen);
  });
});

describe('useLoginForm 들어올 때 받은 state', () => {
  it('안내와 이메일을 보이고 history state를 지운다', async () => {
    const { result, lastLocation } = setup({
      notice: 'signup_login_failed',
      email: 'a@example.com',
    });
    expect(result.current.state.notice).toEqual(ErrorCode.SIGNUP_LOGIN_FAILED);
    expect(result.current.state.values.email).toBe('a@example.com');
    await waitFor(() =>
      expect(lastLocation()).toEqual({ path: '/login', state: null }),
    );
    expect(result.current.state.notice).toEqual(ErrorCode.SIGNUP_LOGIN_FAILED);
  });

  it('세션 만료 안내는 AUTH_INVALID_TOKEN 문구이고 제출하면 사라진다', () => {
    loginMock.mockReturnValue(new Promise(() => {}));
    const { result } = setup({ notice: 'session_expired' });
    expect(result.current.state.notice).toEqual(ErrorCode.AUTH_INVALID_TOKEN);
    fill(result, 'a@example.com', 'password1');
    expect(result.current.state.notice).toEqual(ErrorCode.AUTH_INVALID_TOKEN);
    act(() => result.current.submit());
    expect(result.current.state.notice).toBeNull();
  });

  it('state가 없으면 안내도 없고 history도 바꾸지 않는다', async () => {
    const { result, onLocation } = setup();
    expect(result.current.state.notice).toBeNull();
    await act(async () => {});
    expect(onLocation).toHaveBeenCalledTimes(1);
  });
});

describe('useLoginForm 체험하기(046)', () => {
  it('성공하면 토큰을 저장하고 받은 from으로 간다. 입력은 쓰지 않는다', async () => {
    trialMock.mockResolvedValue({ accessToken: 'trial-tok', expiresIn: 3600 });
    const { result, lastLocation } = setup({ from: '/usage' });
    act(() => result.current.submitAlternate());
    expect(result.current.state).toMatchObject({
      submitting: true,
      pendingVia: 'alternate',
    });
    await waitFor(() => expect(lastLocation()?.path).toBe('/usage'));
    expect(trialMock).toHaveBeenCalledWith(expect.any(AbortSignal));
    expect(loginMock).not.toHaveBeenCalled();
    expect(saveMock).toHaveBeenCalledWith({
      accessToken: 'trial-tok',
      expiresAt: NOW + 3_600_000,
    });
  });

  it('제출과 같은 틱에 겹쳐도 요청은 하나다(어느 쪽이 먼저든)', () => {
    loginMock.mockReturnValue(new Promise(() => {}));
    trialMock.mockReturnValue(new Promise(() => {}));
    const first = setup();
    fill(first.result, 'a@example.com', 'password1');
    act(() => {
      first.result.current.submit();
      first.result.current.submitAlternate();
    });
    expect(loginMock).toHaveBeenCalledTimes(1);
    expect(trialMock).not.toHaveBeenCalled();
    first.unmount();

    const second = setup();
    fill(second.result, 'a@example.com', 'password1');
    act(() => {
      second.result.current.submitAlternate();
      second.result.current.submit();
      second.result.current.submitAlternate();
    });
    expect(trialMock).toHaveBeenCalledTimes(1);
    expect(loginMock).toHaveBeenCalledTimes(1);
  });

  it('실패하면 폼 에러이고 비밀번호·초점은 그대로다. 안내와 이전 에러는 지운다', async () => {
    trialMock.mockRejectedValue(new AppError(ErrorCode.AUTH_RATE_LIMITED));
    const { result } = setup({ notice: 'session_expired' });
    const { password } = attachInputs(result);
    fill(result, 'a@example.com', 'password1');
    act(() => result.current.submitAlternate());
    expect(result.current.state.notice).toBeNull();
    await waitFor(() =>
      expect(result.current.state.formError).toEqual(
        ErrorCode.AUTH_RATE_LIMITED,
      ),
    );
    expect(result.current.state).toMatchObject({
      submitting: false,
      pendingVia: null,
    });
    expect(result.current.state.values.password).toBe('password1');
    expect(document.activeElement).not.toBe(password);
  });

  it('로그인의 429는 비밀번호를 비우지 않는다', async () => {
    loginMock.mockRejectedValue(new AppError(ErrorCode.AUTH_RATE_LIMITED));
    const { result } = setup();
    fill(result, 'a@example.com', 'password1');
    act(() => result.current.submit());
    await waitFor(() =>
      expect(result.current.state.formError).toEqual(
        ErrorCode.AUTH_RATE_LIMITED,
      ),
    );
    expect(result.current.state.values.password).toBe('password1');
  });

  it('언마운트하면 요청을 취소하고 늦게 온 성공은 저장·이동하지 않는다', async () => {
    let resolve: (value: {
      accessToken: string;
      expiresIn: number;
    }) => void = () => {};
    trialMock.mockReturnValue(new Promise((r) => (resolve = r)));
    const { result, unmount, onLocation } = setup();
    act(() => result.current.submitAlternate());
    const signal = trialMock.mock.calls[0][0];
    const seen = onLocation.mock.calls.length;
    unmount();
    expect(signal?.aborted).toBe(true);
    await act(async () => resolve({ accessToken: 'tok', expiresIn: 3600 }));
    expect(saveMock).not.toHaveBeenCalled();
    expect(onLocation.mock.calls.length).toBe(seen);
  });
});
