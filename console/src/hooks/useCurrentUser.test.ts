import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement, useEffect, type ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getMe } from '../data/authRepository';
import { sessionRepository } from '../data/sessionRepository';
import { AppError, ErrorCode } from '../errors/AppError';
import { useCurrentUser } from './useCurrentUser';

vi.mock('../data/authRepository', () => ({ getMe: vi.fn() }));
vi.mock('../data/sessionRepository', () => ({
  sessionRepository: { read: vi.fn(), save: vi.fn(), clear: vi.fn() },
}));

const getMeMock = vi.mocked(getMe);
const readMock = vi.mocked(sessionRepository.read);
const clearMock = vi.mocked(sessionRepository.clear);
const user = { id: 'u1', email: 'a@example.com' };

/** 로그인 화면에 도착한 location의 state를 기록한다. */
const onLogin = vi.fn<(state: unknown) => void>();
function LoginProbe(): null {
  const location = useLocation();
  useEffect(() => onLogin(location.state), [location.state]);
  return null;
}
function loginState(): unknown {
  return onLogin.mock.lastCall?.[0];
}

function wrapper({ children }: { children: ReactNode }): ReactNode {
  return createElement(
    MemoryRouter,
    { initialEntries: ['/?tab=1'] },
    createElement(
      Routes,
      null,
      createElement(Route, { path: '/', element: children }),
      createElement(Route, {
        path: '/login',
        element: createElement(LoginProbe),
      }),
    ),
  );
}

beforeEach(() => {
  readMock.mockReturnValue({
    accessToken: 'tok',
    expiresAt: Date.now() + 60_000,
  });
});

afterEach(() => {
  vi.clearAllMocks();
});

describe('useCurrentUser', () => {
  it('토큰으로 내 정보를 가져온다', async () => {
    getMeMock.mockResolvedValue(user);
    const { result } = renderHook(() => useCurrentUser(), { wrapper });
    expect(result.current.state).toEqual({ status: 'loading' });
    await waitFor(() =>
      expect(result.current.state).toEqual({ status: 'ready', user }),
    );
    expect(getMeMock).toHaveBeenCalledWith('tok', expect.any(AbortSignal));
  });

  it('401이면 토큰을 지우고 원래 경로와 세션 만료 안내를 넘겨 로그인 화면으로 간다', async () => {
    getMeMock.mockRejectedValue(new AppError(ErrorCode.AUTH_INVALID_TOKEN));
    renderHook(() => useCurrentUser(), { wrapper });
    await waitFor(() => expect(onLogin).toHaveBeenCalled());
    expect(clearMock).toHaveBeenCalled();
    expect(loginState()).toEqual({
      from: '/?tab=1',
      notice: 'session_expired',
    });
  });

  it('토큰이 없거나 만료됐으면 요청 없이 세션 만료 안내와 함께 로그인 화면으로 간다', async () => {
    readMock.mockReturnValue(null);
    renderHook(() => useCurrentUser(), { wrapper });
    await waitFor(() => expect(onLogin).toHaveBeenCalled());
    expect(getMeMock).not.toHaveBeenCalled();
    expect(loginState()).toEqual({
      from: '/?tab=1',
      notice: 'session_expired',
    });
  });

  it.each([
    [
      '네트워크',
      new AppError(ErrorCode.NETWORK_ERROR),
      ErrorCode.NETWORK_ERROR,
    ],
    ['500', new AppError(ErrorCode.UNKNOWN_ERROR), ErrorCode.UNKNOWN_ERROR],
    ['예상 못 한 에러', new Error('x'), ErrorCode.UNKNOWN_ERROR],
  ])(
    '%s 에러면 에러 상태가 되고 다시 시도할 수 있다',
    async (_, error, expected) => {
      getMeMock.mockRejectedValueOnce(error).mockResolvedValueOnce(user);
      const { result } = renderHook(() => useCurrentUser(), { wrapper });
      await waitFor(() => expect(result.current.state.status).toBe('error'));
      expect(result.current.state).toEqual({
        status: 'error',
        error: { code: expected.code, message: expected.message },
      });
      expect(onLogin).not.toHaveBeenCalled();

      act(() => result.current.retry());
      expect(result.current.state).toEqual({ status: 'loading' });
      await waitFor(() =>
        expect(result.current.state).toEqual({ status: 'ready', user }),
      );
      expect(getMeMock).toHaveBeenCalledTimes(2);
    },
  );

  it('언마운트하면 요청을 취소한다', () => {
    getMeMock.mockReturnValue(new Promise(() => {}));
    const { unmount } = renderHook(() => useCurrentUser(), { wrapper });
    const signal = getMeMock.mock.calls[0][1];
    unmount();
    expect(signal?.aborted).toBe(true);
  });

  it('StrictMode에서 취소된 첫 요청의 늦은 결과는 버리고 두 번째 결과를 쓴다', async () => {
    let resolveFirst: (value: typeof user) => void = () => {};
    getMeMock
      .mockReturnValueOnce(new Promise((resolve) => (resolveFirst = resolve)))
      .mockResolvedValueOnce(user);
    // renderHook의 wrapper로 StrictMode를 넣으면 effect가 한 번만 돈다. 옵션으로 켠다.
    const { result } = renderHook(() => useCurrentUser(), {
      wrapper,
      reactStrictMode: true,
    });
    expect(getMeMock).toHaveBeenCalledTimes(2);
    expect(getMeMock.mock.calls[0][1]?.aborted).toBe(true);
    await waitFor(() =>
      expect(result.current.state).toEqual({ status: 'ready', user }),
    );
    await act(async () =>
      resolveFirst({ id: 'old', email: 'old@example.com' }),
    );
    expect(result.current.state).toEqual({ status: 'ready', user });
  });

  it('취소로 끝난 요청은 에러 상태로 만들지 않는다', async () => {
    getMeMock.mockRejectedValue(new DOMException('aborted', 'AbortError'));
    const { result, unmount } = renderHook(() => useCurrentUser(), { wrapper });
    await act(async () => {});
    expect(result.current.state).toEqual({ status: 'loading' });
    unmount();
  });

  it('로그아웃하면 토큰을 지우고 안내 없이 로그인 화면으로 간다', async () => {
    getMeMock.mockResolvedValue(user);
    const { result } = renderHook(() => useCurrentUser(), { wrapper });
    await waitFor(() => expect(result.current.state.status).toBe('ready'));
    act(() => result.current.logout());
    expect(clearMock).toHaveBeenCalled();
    expect(onLogin).toHaveBeenCalledWith(null);
  });
});
