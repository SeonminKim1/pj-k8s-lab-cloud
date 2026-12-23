import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionRepository } from '../data/sessionRepository';
import { getUsage } from '../data/usageRepository';
import { AppError, ErrorCode } from '../errors/AppError';
import { createNavigationHarness } from '../test/navigationHarness';
import type { UsageReport } from '../types/usage';
import { useMonthlyTotal } from './useMonthlyTotal';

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

describe('useMonthlyTotal', () => {
  it('month 없이 불러 응답의 달과 합계 금액을 돌려준다', async () => {
    usageMock.mockResolvedValue(report('1234.50'));
    const { wrapper } = createNavigationHarness();
    const { result } = renderHook(() => useMonthlyTotal(), { wrapper });
    expect(result.current).toBeNull();
    await flush();
    expect(usageMock).toHaveBeenCalledWith({
      token: 'tok',
      month: null,
      signal: expect.any(AbortSignal),
    });
    expect(result.current).toEqual({
      month: { year: 2026, month: 12 },
      amount: '1234.50',
    });
  });

  it('경로가 바뀌면 다시 부르고, 쿼리만 바뀌면 부르지 않는다', async () => {
    usageMock.mockResolvedValue(report('1.00'));
    const { wrapper, go } = createNavigationHarness('/usage');
    renderHook(() => useMonthlyTotal(), { wrapper });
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
    const { result } = renderHook(() => useMonthlyTotal(), { wrapper });
    await flush();
    const next = deferred<UsageReport>();
    usageMock.mockReturnValueOnce(next.promise);
    go('/usage');
    await flush();
    expect(result.current?.amount).toBe('1.00');
    next.resolve(report('2.00'));
    await flush();
    expect(result.current?.amount).toBe('2.00');
  });

  it('실패하면 직전 값을 그대로 둔다. 처음부터 실패하면 null', async () => {
    usageMock
      .mockRejectedValueOnce(new AppError(ErrorCode.NETWORK_ERROR))
      .mockResolvedValueOnce(report('3.00'))
      .mockRejectedValueOnce(new AppError(ErrorCode.UNKNOWN_ERROR));
    const { wrapper, go } = createNavigationHarness();
    const { result } = renderHook(() => useMonthlyTotal(), { wrapper });
    await flush();
    expect(result.current).toBeNull();
    go('/usage');
    await flush();
    expect(result.current?.amount).toBe('3.00');
    go('/');
    await flush();
    expect(result.current?.amount).toBe('3.00');
  });

  it('새 요청은 옛 요청을 취소하고, 늦게 온 옛 응답은 무시한다', async () => {
    const old = deferred<UsageReport>();
    usageMock
      .mockReturnValueOnce(old.promise)
      .mockResolvedValueOnce(report('5.00'));
    const { wrapper, go } = createNavigationHarness();
    const { result } = renderHook(() => useMonthlyTotal(), { wrapper });
    go('/usage');
    await flush();
    expect(usageMock.mock.calls[0][0].signal?.aborted).toBe(true);
    old.resolve(report('9.00'));
    await flush();
    expect(result.current?.amount).toBe('5.00');
  });

  it('401이면 토큰을 지우고 로그인 화면으로 간다', async () => {
    usageMock.mockRejectedValue(new AppError(ErrorCode.AUTH_INVALID_TOKEN));
    const { wrapper, location } = createNavigationHarness();
    renderHook(() => useMonthlyTotal(), { wrapper });
    await flush();
    expect(clearMock).toHaveBeenCalled();
    expect(location().path).toBe('/login');
  });

  it('언마운트하면 진행 중인 요청을 취소한다', () => {
    usageMock.mockReturnValue(new Promise(() => {}));
    const { wrapper } = createNavigationHarness();
    const { unmount } = renderHook(() => useMonthlyTotal(), { wrapper });
    const signal = usageMock.mock.calls[0][0].signal;
    unmount();
    expect(signal?.aborted).toBe(true);
  });
});
