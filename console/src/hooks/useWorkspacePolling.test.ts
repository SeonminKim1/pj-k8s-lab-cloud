import { act, renderHook } from '@testing-library/react';
import { createElement, useEffect, type ReactNode } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionRepository } from '../data/sessionRepository';
import { listWorkspaces } from '../data/workspaceRepository';
import { AppError, ErrorCode } from '../errors/AppError';
import type { Workspace, WorkspaceStatus } from '../types/workspace';
import { useWorkspacePolling } from './useWorkspacePolling';

vi.mock('../data/workspaceRepository', () => ({
  listWorkspaces: vi.fn(),
}));
vi.mock('../data/sessionRepository', () => ({
  sessionRepository: { read: vi.fn(), save: vi.fn(), clear: vi.fn() },
}));

const listMock = vi.mocked(listWorkspaces);
const readMock = vi.mocked(sessionRepository.read);
const clearMock = vi.mocked(sessionRepository.clear);

function ws(name: string, status: WorkspaceStatus = 'running'): Workspace {
  return {
    name,
    type: 'notebook',
    size: 'small',
    desiredState: 'running',
    status,
    reason: null,
    stopReason: null,
    url: null,
    createdAt: new Date('2026-12-17T09:30:00.000Z'),
  };
}

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
};
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** 로그인 화면에 도착했는지 기록한다. */
const onLogin = vi.fn<(state: unknown) => void>();
function LoginProbe(): null {
  const location = useLocation();
  useEffect(() => onLogin(location.state), [location.state]);
  return null;
}

function routes(children: ReactNode): ReactNode {
  return createElement(
    MemoryRouter,
    { initialEntries: ['/'] },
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
function wrapper({ children }: { children: ReactNode }): ReactNode {
  return routes(children);
}

let visibility: DocumentVisibilityState = 'visible';
function setVisibility(value: DocumentVisibilityState): void {
  visibility = value;
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

/** 가짜 시간을 진행하고 그 사이 끝난 promise를 반영한다. */
async function advance(ms: number): Promise<void> {
  await act(() => vi.advanceTimersByTimeAsync(ms));
}

function signalOf(call: number): AbortSignal {
  const signal = listMock.mock.calls[call][1];
  if (signal === undefined) throw new Error('signal 없음');
  return signal;
}

beforeEach(() => {
  vi.useFakeTimers();
  visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => visibility,
  });
  readMock.mockReturnValue({
    accessToken: 'tok',
    expiresAt: Date.now() + 3_600_000,
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  listMock.mockReset();
});

describe('처음 불러오기', () => {
  it('상태가 그대로면 다시 그려도 같은 handle을 돌려준다(Context 값)', async () => {
    listMock.mockResolvedValue([ws('a')]);
    const { result, rerender } = renderHook(() => useWorkspacePolling(), {
      wrapper,
    });
    await advance(0);
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
  });

  it('성공하면 목록을 보이고 폴링을 시작한다(멈춘 항목만 있으면 30초)', async () => {
    listMock.mockResolvedValue([ws('a')]);
    const { result } = renderHook(() => useWorkspacePolling(), { wrapper });
    expect(result.current.state.load).toBe('loading');

    await advance(0);
    expect(result.current.state).toMatchObject({
      load: 'ready',
      items: [ws('a')],
    });
    expect(listMock).toHaveBeenCalledWith('tok', expect.any(AbortSignal));
    expect(listMock).toHaveBeenCalledTimes(1);

    await advance(29_999);
    expect(listMock).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(listMock).toHaveBeenCalledTimes(2);
  });

  it('바뀌는 중인 항목이 있으면 5초 뒤 다시 부른다', async () => {
    listMock.mockResolvedValue([ws('a', 'pending')]);
    renderHook(() => useWorkspacePolling(), { wrapper });
    await advance(0);
    await advance(4_999);
    expect(listMock).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(listMock).toHaveBeenCalledTimes(2);
  });

  it('빈 목록도 ready이고 30초 주기', async () => {
    listMock.mockResolvedValue([]);
    const { result } = renderHook(() => useWorkspacePolling(), { wrapper });
    await advance(0);
    expect(result.current.state).toMatchObject({ load: 'ready', items: [] });
    await advance(30_000);
    expect(listMock).toHaveBeenCalledTimes(2);
  });

  it('실패하면 실패 화면이고 자동으로 다시 부르지 않는다. 다시 시도가 성공하면 폴링을 시작한다', async () => {
    listMock
      .mockRejectedValueOnce(new AppError(ErrorCode.NETWORK_ERROR))
      .mockResolvedValue([ws('a')]);
    const { result } = renderHook(() => useWorkspacePolling(), { wrapper });
    await advance(0);
    expect(result.current.state).toMatchObject({
      load: 'failed',
      loadError: ErrorCode.NETWORK_ERROR,
    });

    await advance(120_000);
    expect(listMock).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    act(() => result.current.retry());
    expect(result.current.state.load).toBe('loading');
    await advance(0);
    expect(result.current.state.load).toBe('ready');
    expect(listMock).toHaveBeenCalledTimes(2);

    await advance(30_000);
    expect(listMock).toHaveBeenCalledTimes(3);
  });

  it('예상 못 한 에러는 UNKNOWN_ERROR로 보인다', async () => {
    listMock.mockRejectedValue(new Error('x'));
    const { result } = renderHook(() => useWorkspacePolling(), { wrapper });
    await advance(0);
    expect(result.current.state.loadError?.code).toBe(
      ErrorCode.UNKNOWN_ERROR.code,
    );
  });

  it('진행 중이거나 성공한 뒤의 retry는 요청을 보내지 않는다', async () => {
    const first = deferred<Workspace[]>();
    listMock.mockReturnValueOnce(first.promise).mockResolvedValue([]);
    const { result } = renderHook(() => useWorkspacePolling(), { wrapper });
    act(() => result.current.retry());
    expect(listMock).toHaveBeenCalledTimes(1);

    first.resolve([]);
    await advance(0);
    act(() => result.current.retry());
    expect(listMock).toHaveBeenCalledTimes(1);
  });
});

describe('폴링', () => {
  it('첫 성공 뒤 실패는 목록을 두고 안내를 켜고, 마지막 목록 기준으로 계속 부른다. 다음 성공이 안내를 지운다', async () => {
    listMock
      .mockResolvedValueOnce([ws('a', 'pending')])
      .mockRejectedValueOnce(new AppError(ErrorCode.NETWORK_ERROR))
      .mockResolvedValue([ws('a')]);
    const { result } = renderHook(() => useWorkspacePolling(), { wrapper });
    await advance(0);

    await advance(5_000);
    expect(result.current.state).toMatchObject({
      load: 'ready',
      items: [ws('a', 'pending')],
      refreshFailed: true,
    });

    // 마지막 목록에 바뀌는 중인 항목이 있으므로 5초 뒤
    await advance(5_000);
    expect(listMock).toHaveBeenCalledTimes(3);
    expect(result.current.state).toMatchObject({
      items: [ws('a')],
      refreshFailed: false,
    });
  });

  it('응답이 오기 전에는 다음 요청을 예약하지 않는다', async () => {
    const slow = deferred<Workspace[]>();
    listMock
      .mockResolvedValueOnce([ws('a', 'pending')])
      .mockReturnValueOnce(slow.promise);
    renderHook(() => useWorkspacePolling(), { wrapper });
    await advance(0);
    await advance(5_000);
    expect(listMock).toHaveBeenCalledTimes(2);

    await advance(60_000);
    expect(listMock).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('새 요청은 옛 요청을 취소하고, 늦게 온 옛 응답은 무시한다', async () => {
    const old = deferred<Workspace[]>();
    listMock
      .mockResolvedValueOnce([ws('a', 'pending')])
      .mockReturnValueOnce(old.promise)
      .mockResolvedValue([ws('new')]);
    const { result } = renderHook(() => useWorkspacePolling(), { wrapper });
    await advance(0);
    await advance(5_000);
    expect(listMock).toHaveBeenCalledTimes(2);

    // 탭을 숨겼다 다시 보이면 진행 중인 요청을 취소하고 바로 새로 부른다.
    setVisibility('hidden');
    setVisibility('visible');
    expect(listMock).toHaveBeenCalledTimes(3);
    expect(signalOf(1).aborted).toBe(true);
    await advance(0);
    expect(result.current.state.items).toEqual([ws('new')]);

    old.resolve([ws('old')]);
    await advance(0);
    expect(result.current.state.items).toEqual([ws('new')]);
  });

  it('탭이 숨으면 부르지 않고, 다시 보이면 바로 한 번 부른 뒤 주기로 돌아간다', async () => {
    listMock.mockResolvedValue([ws('a')]);
    renderHook(() => useWorkspacePolling(), { wrapper });
    await advance(0);

    setVisibility('hidden');
    expect(vi.getTimerCount()).toBe(0);
    await advance(120_000);
    expect(listMock).toHaveBeenCalledTimes(1);

    setVisibility('visible');
    expect(listMock).toHaveBeenCalledTimes(2);
    await advance(0);
    await advance(30_000);
    expect(listMock).toHaveBeenCalledTimes(3);
  });

  it('숨은 동안 끝난 요청은 다음을 예약하지 않는다', async () => {
    const pending = deferred<Workspace[]>();
    listMock.mockReturnValueOnce(pending.promise).mockResolvedValue([]);
    renderHook(() => useWorkspacePolling(), { wrapper });
    setVisibility('hidden');

    pending.resolve([ws('a')]);
    await advance(120_000);
    expect(listMock).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    setVisibility('visible');
    expect(listMock).toHaveBeenCalledTimes(2);
  });

  it('처음 불러오기 전에는 다시 보여도 부르지 않는다', async () => {
    listMock.mockRejectedValue(new AppError(ErrorCode.NETWORK_ERROR));
    renderHook(() => useWorkspacePolling(), { wrapper });
    await advance(0);
    setVisibility('hidden');
    setVisibility('visible');
    expect(listMock).toHaveBeenCalledTimes(1);
  });
});

describe('다음 새로 고침 예약(nextRefresh, 049)', () => {
  it('처음 불러오기 전과 요청 중에는 null이고, 응답 뒤 예약 시각과 간격(30초)을 준다', async () => {
    vi.setSystemTime(new Date('2026-12-26T00:00:00.000Z'));
    const second = deferred<Workspace[]>();
    listMock
      .mockResolvedValueOnce([ws('a')])
      .mockReturnValueOnce(second.promise);
    const { result } = renderHook(() => useWorkspacePolling(), { wrapper });
    expect(result.current.nextRefresh).toBeNull();

    await advance(0);
    expect(result.current.nextRefresh).toEqual({
      at: Date.parse('2026-12-26T00:00:00.000Z'),
      delayMs: 30_000,
    });

    await advance(30_000);
    expect(listMock).toHaveBeenCalledTimes(2);
    expect(result.current.nextRefresh).toBeNull();

    second.resolve([ws('a', 'pending')]);
    await advance(0);
    expect(result.current.nextRefresh).toEqual({
      at: Date.parse('2026-12-26T00:00:30.000Z'),
      delayMs: 5_000,
    });
  });

  it('바로 다시 부르면(reload) 요청 중 null, 응답 뒤 새 예약', async () => {
    const slow = deferred<Workspace[]>();
    listMock.mockResolvedValueOnce([ws('a')]).mockReturnValueOnce(slow.promise);
    const { result } = renderHook(() => useWorkspacePolling(), { wrapper });
    await advance(0);
    expect(result.current.nextRefresh?.delayMs).toBe(30_000);

    act(() => result.current.reload());
    expect(result.current.nextRefresh).toBeNull();
    slow.resolve([ws('a', 'pending')]);
    await advance(0);
    expect(result.current.nextRefresh?.delayMs).toBe(5_000);
  });

  it('갱신이 실패해도 다음 요청을 예약한다', async () => {
    listMock
      .mockResolvedValueOnce([ws('a')])
      .mockRejectedValueOnce(new AppError(ErrorCode.NETWORK_ERROR));
    const { result } = renderHook(() => useWorkspacePolling(), { wrapper });
    await advance(0);
    await advance(30_000);
    expect(result.current.state.refreshFailed).toBe(true);
    expect(result.current.nextRefresh?.delayMs).toBe(30_000);
  });

  it('처음 불러오기 실패면 예약이 없다', async () => {
    listMock.mockRejectedValue(new AppError(ErrorCode.NETWORK_ERROR));
    const { result } = renderHook(() => useWorkspacePolling(), { wrapper });
    await advance(0);
    expect(result.current.nextRefresh).toBeNull();
  });

  it('탭이 숨으면 null, 다시 보이면 요청 중 null 뒤 새 예약', async () => {
    const again = deferred<Workspace[]>();
    listMock
      .mockResolvedValueOnce([ws('a')])
      .mockReturnValueOnce(again.promise);
    const { result } = renderHook(() => useWorkspacePolling(), { wrapper });
    await advance(0);
    expect(result.current.nextRefresh).not.toBeNull();

    setVisibility('hidden');
    expect(result.current.nextRefresh).toBeNull();
    setVisibility('visible');
    expect(result.current.nextRefresh).toBeNull();
    again.resolve([ws('a')]);
    await advance(0);
    expect(result.current.nextRefresh?.delayMs).toBe(30_000);
  });
});

describe('인증 실패', () => {
  it('401이면 토큰을 지우고 로그인 화면으로 가며 다시 부르지 않는다', async () => {
    listMock.mockRejectedValue(new AppError(ErrorCode.AUTH_INVALID_TOKEN));
    renderHook(() => useWorkspacePolling(), { wrapper });
    await advance(0);
    expect(clearMock).toHaveBeenCalled();
    expect(onLogin).toHaveBeenCalledWith({
      from: '/',
      notice: 'session_expired',
    });
    await advance(60_000);
    expect(listMock).toHaveBeenCalledTimes(1);
  });

  it('폴링 중 401도 로그인 화면으로 간다', async () => {
    listMock
      .mockResolvedValueOnce([ws('a')])
      .mockRejectedValue(new AppError(ErrorCode.AUTH_INVALID_TOKEN));
    renderHook(() => useWorkspacePolling(), { wrapper });
    await advance(0);
    await advance(30_000);
    expect(onLogin).toHaveBeenCalled();
  });

  it('토큰이 없으면 요청 없이 로그인 화면으로 간다', async () => {
    readMock.mockReturnValue(null);
    renderHook(() => useWorkspacePolling(), { wrapper });
    await advance(0);
    expect(listMock).not.toHaveBeenCalled();
    expect(onLogin).toHaveBeenCalled();
  });
});

describe('정리', () => {
  it('언마운트하면 진행 중인 요청을 취소하고 타이머를 남기지 않는다', async () => {
    const pending = deferred<Workspace[]>();
    listMock.mockReturnValueOnce(pending.promise);
    const { unmount } = renderHook(() => useWorkspacePolling(), { wrapper });
    unmount();
    expect(signalOf(0).aborted).toBe(true);

    pending.resolve([ws('a')]);
    await advance(60_000);
    expect(listMock).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('폴링 예약 중에 언마운트하면 타이머를 지운다', async () => {
    listMock.mockResolvedValue([ws('a')]);
    const { unmount } = renderHook(() => useWorkspacePolling(), { wrapper });
    await advance(0);
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('StrictMode: 첫 요청 하나는 취소되고, 폴링 타이머는 하나만 남는다', async () => {
    listMock.mockResolvedValue([ws('a')]);
    const { result } = renderHook(() => useWorkspacePolling(), {
      wrapper,
      // wrapper에 StrictMode를 넣으면 effect가 두 번 돌지 않는다(직접 확인).
      reactStrictMode: true,
    });
    expect(listMock).toHaveBeenCalledTimes(2);
    expect(signalOf(0).aborted).toBe(true);

    await advance(0);
    expect(result.current.state.load).toBe('ready');
    expect(vi.getTimerCount()).toBe(1);

    await advance(30_000);
    expect(listMock).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(1);
  });
});

/** 목록이 보인 상태(`a` 하나, 실행 중)로 시작한다. */
async function renderReady() {
  listMock.mockResolvedValue([ws('a')]);
  const view = renderHook(() => useWorkspacePolling(), { wrapper });
  await advance(0);
  listMock.mockClear();
  return view;
}

describe('reload', () => {
  it('바로 다시 부르고 진행 중인 목록 요청을 취소한다. 바뀌는 중이면 5초 주기로 이어진다', async () => {
    const { result } = await renderReady();
    const pending = deferred<Workspace[]>();
    listMock.mockReturnValueOnce(pending.promise);
    listMock.mockResolvedValueOnce([ws('new', 'pending'), ws('a')]);
    act(() => result.current.reload());
    act(() => result.current.reload());
    expect(listMock).toHaveBeenCalledTimes(2);
    expect(signalOf(0).aborted).toBe(true);

    await advance(0);
    expect(result.current.state.items.map((w) => w.name)).toEqual(['new', 'a']);
    listMock.mockResolvedValue([ws('new'), ws('a')]);
    await advance(5_000);
    expect(listMock).toHaveBeenCalledTimes(3);
  });

  it('처음 불러오기가 끝나기 전에는 무시한다', async () => {
    const pending = deferred<Workspace[]>();
    listMock.mockReturnValueOnce(pending.promise);
    const { result } = renderHook(() => useWorkspacePolling(), { wrapper });
    act(() => result.current.reload());
    expect(listMock).toHaveBeenCalledTimes(1);
    expect(signalOf(0).aborted).toBe(false);
  });
});

describe('refreshNow', () => {
  it('처음 불러오기 전에는 요청하지 않고 바로 끝난다', async () => {
    const pending = deferred<Workspace[]>();
    listMock.mockReturnValueOnce(pending.promise);
    const { result } = renderHook(() => useWorkspacePolling(), { wrapper });
    let done = false;
    await act(async () => {
      await result.current.refreshNow();
      done = true;
    });
    expect(done).toBe(true);
    expect(listMock).toHaveBeenCalledTimes(1);
    expect(signalOf(0).aborted).toBe(false);
  });

  it('처음 실패 뒤에도 요청하지 않는다(다시 시도만 다시 시작한다)', async () => {
    listMock.mockRejectedValueOnce(new AppError(ErrorCode.NETWORK_ERROR));
    const { result } = renderHook(() => useWorkspacePolling(), { wrapper });
    await advance(0);
    await act(() => result.current.refreshNow());
    expect(listMock).toHaveBeenCalledTimes(1);
    expect(result.current.state.load).toBe('failed');
  });

  it('불러온 뒤에는 새 목록을 반영한 다음에 끝난다', async () => {
    const { result } = await renderReady();
    const next = deferred<Workspace[]>();
    listMock.mockReturnValueOnce(next.promise);
    let done = false;
    act(() => {
      void result.current.refreshNow().then(() => {
        done = true;
      });
    });
    await advance(0);
    expect(done).toBe(false);

    next.resolve([ws('b')]);
    await advance(0);
    expect(done).toBe(true);
    expect(result.current.state.items.map((w) => w.name)).toEqual(['b']);
  });

  it('기다리는 중에 reload가 오면 옛 요청은 취소되고 promise는 끝난다', async () => {
    const { result } = await renderReady();
    const old = deferred<Workspace[]>();
    listMock.mockReturnValueOnce(old.promise);
    listMock.mockResolvedValueOnce([ws('b')]);
    let done = false;
    act(() => {
      void result.current.refreshNow().then(() => {
        done = true;
      });
    });
    act(() => result.current.reload());
    expect(signalOf(0).aborted).toBe(true);

    // 취소된 요청은 apiClient처럼 AbortError로 끝난다.
    old.reject(new DOMException('aborted', 'AbortError'));
    await advance(0);
    expect(done).toBe(true);
    expect(result.current.state.items.map((w) => w.name)).toEqual(['b']);
  });

  it('렌더가 바뀌어도 같은 함수다', async () => {
    const { result } = await renderReady();
    const first = result.current.refreshNow;
    listMock.mockResolvedValue([ws('b')]);
    act(() => result.current.reload());
    await advance(0);
    expect(result.current.refreshNow).toBe(first);
  });
});
