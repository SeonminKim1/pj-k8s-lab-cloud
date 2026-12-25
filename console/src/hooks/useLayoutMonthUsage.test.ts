import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionRepository } from '../data/sessionRepository';
import { getUsage } from '../data/usageRepository';
import { AppError, ErrorCode } from '../errors/AppError';
import { createNavigationHarness } from '../test/navigationHarness';
import type { UsageReport } from '../types/usage';
import {
  LAYOUT_MONTH_USAGE_REFRESH_MS,
  useLayoutMonthUsage,
} from './useLayoutMonthUsage';

vi.mock('../data/usageRepository', () => ({ getUsage: vi.fn() }));
vi.mock('../data/sessionRepository', () => ({
  sessionRepository: { read: vi.fn(), save: vi.fn(), clear: vi.fn() },
}));

const usageMock = vi.mocked(getUsage);
const readMock = vi.mocked(sessionRepository.read);
const clearMock = vi.mocked(sessionRepository.clear);

function report(amount: string, month = 12): UsageReport {
  return {
    month: { year: 2026, month },
    total: { usageMs: 0, amount },
    days: [],
    workspaces: [],
  };
}

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

async function flush(): Promise<void> {
  await act(async () => {});
}

beforeEach(() => {
  readMock.mockReturnValue({ accessToken: 'tok', expiresAt: Date.now() + 1e6 });
});
afterEach(() => {
  vi.clearAllMocks();
  usageMock.mockReset();
});

describe('useLayoutMonthUsage', () => {
  it('month 없이 불러 응답 전체를 돌려준다', async () => {
    usageMock.mockResolvedValue(report('1234.50'));
    const { wrapper } = createNavigationHarness();
    const { result } = renderHook(() => useLayoutMonthUsage(), { wrapper });
    expect(result.current).toBeNull();
    await flush();
    expect(usageMock).toHaveBeenCalledWith({
      token: 'tok',
      month: null,
      signal: expect.any(AbortSignal),
    });
    expect(result.current).toEqual(report('1234.50'));
  });

  it('경로가 바뀌면 다시 부르고, 쿼리만 바뀌면 부르지 않는다', async () => {
    usageMock.mockResolvedValue(report('1.00'));
    const { wrapper, go } = createNavigationHarness('/usage');
    renderHook(() => useLayoutMonthUsage(), { wrapper });
    await flush();
    go('/usage?month=2026-11');
    await flush();
    expect(usageMock).toHaveBeenCalledTimes(1);
    go('/');
    await flush();
    expect(usageMock).toHaveBeenCalledTimes(2);
  });

  it('다시 부르는 중에는 직전 값을 두고, 새 값이 오면 바꾼다', async () => {
    usageMock.mockResolvedValueOnce(report('1.00'));
    const { wrapper, go } = createNavigationHarness();
    const { result } = renderHook(() => useLayoutMonthUsage(), { wrapper });
    await flush();
    const next = deferred<UsageReport>();
    usageMock.mockReturnValueOnce(next.promise);
    go('/usage');
    await flush();
    expect(result.current?.total.amount).toBe('1.00');
    next.resolve(report('2.00'));
    await flush();
    expect(result.current?.total.amount).toBe('2.00');
  });

  it('실패하면 직전 값을 그대로 둔다. 처음부터 실패하면 null', async () => {
    usageMock
      .mockRejectedValueOnce(new AppError(ErrorCode.NETWORK_ERROR))
      .mockResolvedValueOnce(report('3.00'))
      .mockRejectedValueOnce(new AppError(ErrorCode.UNKNOWN_ERROR));
    const { wrapper, go } = createNavigationHarness();
    const { result } = renderHook(() => useLayoutMonthUsage(), { wrapper });
    await flush();
    expect(result.current).toBeNull();
    go('/usage');
    await flush();
    expect(result.current?.total.amount).toBe('3.00');
    go('/');
    await flush();
    expect(result.current?.total.amount).toBe('3.00');
  });

  it('새 요청은 옛 요청을 취소하고, 늦게 온 옛 응답은 무시한다', async () => {
    const old = deferred<UsageReport>();
    usageMock
      .mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce(report('5.00'));
    const { wrapper, go } = createNavigationHarness();
    const { result } = renderHook(() => useLayoutMonthUsage(), { wrapper });
    go('/usage');
    await flush();
    expect(usageMock.mock.calls[0][0].signal?.aborted).toBe(true);
    old.resolve(report('9.00'));
    await flush();
    expect(result.current?.total.amount).toBe('5.00');
  });

  it('401이면 토큰을 지우고 로그인 화면으로 간다', async () => {
    usageMock.mockRejectedValue(new AppError(ErrorCode.AUTH_INVALID_TOKEN));
    const { wrapper, location } = createNavigationHarness();
    renderHook(() => useLayoutMonthUsage(), { wrapper });
    await flush();
    expect(clearMock).toHaveBeenCalled();
    expect(location().path).toBe('/login');
  });

  it('언마운트하면 진행 중인 요청을 취소한다', () => {
    usageMock.mockReturnValue(new Promise(() => {}));
    const { wrapper } = createNavigationHarness();
    const { unmount } = renderHook(() => useLayoutMonthUsage(), { wrapper });
    const signal = usageMock.mock.calls[0][0].signal;
    unmount();
    expect(signal?.aborted).toBe(true);
  });
});

function setVisibility(state: DocumentVisibilityState): void {
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => state,
  });
  document.dispatchEvent(new Event('visibilitychange'));
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe('useLayoutMonthUsage 5분 다시 부르기', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    usageMock.mockResolvedValue(report('1.00'));
  });
  afterEach(() => {
    setVisibility('visible');
    vi.useRealTimers();
  });

  it('마지막으로 보낸 요청에서 5분 뒤 다시 부르고 값을 바꾼다', async () => {
    const { wrapper } = createNavigationHarness();
    const { result } = renderHook(() => useLayoutMonthUsage(), { wrapper });
    await flush();
    expect(usageMock).toHaveBeenCalledTimes(1);
    usageMock.mockResolvedValue(report('2.00'));
    await advance(LAYOUT_MONTH_USAGE_REFRESH_MS - 1);
    expect(usageMock).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(usageMock).toHaveBeenCalledTimes(2);
    expect(result.current?.total.amount).toBe('2.00');
    await advance(LAYOUT_MONTH_USAGE_REFRESH_MS);
    expect(usageMock).toHaveBeenCalledTimes(3);
  });

  it('경로 이동으로 보내면 5분을 다시 센다', async () => {
    const { wrapper, go } = createNavigationHarness();
    renderHook(() => useLayoutMonthUsage(), { wrapper });
    await flush();
    await advance(4 * 60_000);
    go('/usage');
    await flush();
    expect(usageMock).toHaveBeenCalledTimes(2);
    // 처음 요청에서 5분이 지나도 부르지 않는다.
    await advance(60_000);
    expect(usageMock).toHaveBeenCalledTimes(2);
    await advance(4 * 60_000);
    expect(usageMock).toHaveBeenCalledTimes(3);
  });

  it('탭이 숨어 있으면 5분이 지나도 부르지 않고, 다시 보이면 바로 부른다', async () => {
    const { wrapper } = createNavigationHarness();
    renderHook(() => useLayoutMonthUsage(), { wrapper });
    await flush();
    setVisibility('hidden');
    await advance(LAYOUT_MONTH_USAGE_REFRESH_MS * 3);
    expect(usageMock).toHaveBeenCalledTimes(1);
    act(() => setVisibility('visible'));
    await flush();
    expect(usageMock).toHaveBeenCalledTimes(2);
  });

  it('다시 보여도 마지막 요청에서 5분이 안 됐으면 부르지 않는다', async () => {
    const { wrapper } = createNavigationHarness();
    renderHook(() => useLayoutMonthUsage(), { wrapper });
    await flush();
    setVisibility('hidden');
    await advance(60_000);
    act(() => setVisibility('visible'));
    await flush();
    expect(usageMock).toHaveBeenCalledTimes(1);
    // 숨기 전에 걸린 5분 타이머는 그대로 돈다.
    await advance(4 * 60_000);
    expect(usageMock).toHaveBeenCalledTimes(2);
  });

  it('언마운트하면 타이머도 정리해 더 부르지 않는다', async () => {
    const { wrapper } = createNavigationHarness();
    const { unmount } = renderHook(() => useLayoutMonthUsage(), { wrapper });
    await flush();
    unmount();
    await advance(LAYOUT_MONTH_USAGE_REFRESH_MS * 2);
    setVisibility('visible');
    expect(usageMock).toHaveBeenCalledTimes(1);
  });
});
