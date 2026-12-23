import { act, renderHook } from '@testing-library/react';
import { createElement, StrictMode, type ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionRepository } from '../data/sessionRepository';
import { getUsage } from '../data/usageRepository';
import { AppError, ErrorCode } from '../errors/AppError';
import { createNavigationHarness } from '../test/navigationHarness';
import type { UsageReport, UsageWorkspace } from '../types/usage';
import { useCurrentMonthUsage } from './useCurrentMonthUsage';

vi.mock('../data/usageRepository', () => ({ getUsage: vi.fn() }));
vi.mock('../data/sessionRepository', () => ({
  sessionRepository: { read: vi.fn(), save: vi.fn(), clear: vi.fn() },
}));

const usageMock = vi.mocked(getUsage);
const readMock = vi.mocked(sessionRepository.read);
const clearMock = vi.mocked(sessionRepository.clear);

const lab1: UsageWorkspace = {
  name: 'lab1',
  firstDate: '2026-12-01',
  lastDate: '2026-12-02',
  usageMs: 60_000,
  amount: '1.00',
};

function report(workspaces: UsageWorkspace[]): UsageReport {
  return {
    month: { year: 2026, month: 12 },
    total: { usageMs: 0, amount: '0.00' },
    days: [],
    workspaces,
  };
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

describe('useCurrentMonthUsage', () => {
  it('month 없이 한 번 불러 workspace별 항목을 준다', async () => {
    usageMock.mockResolvedValue(report([lab1]));
    const { wrapper } = createNavigationHarness('/workspaces/lab1');
    const { result, rerender } = renderHook(() => useCurrentMonthUsage(), {
      wrapper,
    });
    expect(result.current.state).toEqual({ status: 'loading' });
    await flush();
    expect(usageMock).toHaveBeenCalledWith({
      token: 'tok',
      month: null,
      signal: expect.any(AbortSignal),
    });
    expect(result.current.state).toEqual({
      status: 'ready',
      workspaces: [lab1],
    });
    rerender();
    await flush();
    expect(usageMock).toHaveBeenCalledTimes(1);
  });

  it('실패하면 failed, retry로 다시 부른다', async () => {
    usageMock.mockRejectedValueOnce(new AppError(ErrorCode.NETWORK_ERROR));
    usageMock.mockResolvedValue(report([]));
    const { wrapper } = createNavigationHarness('/workspaces/lab1');
    const { result } = renderHook(() => useCurrentMonthUsage(), { wrapper });
    await flush();
    expect(result.current.state).toEqual({
      status: 'failed',
      error: ErrorCode.NETWORK_ERROR,
    });
    act(() => result.current.retry());
    expect(result.current.state).toEqual({ status: 'loading' });
    await flush();
    expect(result.current.state).toEqual({ status: 'ready', workspaces: [] });
    expect(usageMock).toHaveBeenCalledTimes(2);
  });

  it('401이면 로그인 화면으로 간다', async () => {
    usageMock.mockRejectedValue(new AppError(ErrorCode.AUTH_INVALID_TOKEN));
    const { wrapper, location } = createNavigationHarness('/workspaces/lab1');
    renderHook(() => useCurrentMonthUsage(), { wrapper });
    await flush();
    expect(clearMock).toHaveBeenCalled();
    expect(location().path).toBe('/login');
  });

  it('세션이 없으면 요청 없이 로그인 화면으로 간다', async () => {
    readMock.mockReturnValue(null);
    const { wrapper, location } = createNavigationHarness('/workspaces/lab1');
    renderHook(() => useCurrentMonthUsage(), { wrapper });
    await flush();
    expect(usageMock).not.toHaveBeenCalled();
    expect(location().path).toBe('/login');
  });

  it('StrictMode의 두 번째 마운트에서도 결과가 한 번 반영된다', async () => {
    usageMock.mockResolvedValue(report([lab1]));
    const harness = createNavigationHarness('/workspaces/lab1');
    const wrapper = ({ children }: { children: ReactNode }): ReactNode =>
      createElement(StrictMode, null, harness.wrapper({ children }));
    const { result } = renderHook(() => useCurrentMonthUsage(), { wrapper });
    await flush();
    // 마지막 요청은 취소되지 않았다(두 번째 마운트의 요청이 결과를 낸다).
    expect(usageMock.mock.calls.at(-1)?.[0].signal?.aborted).toBe(false);
    expect(result.current.state).toEqual({
      status: 'ready',
      workspaces: [lab1],
    });
  });

  it('언마운트하면 요청을 취소하고 늦은 응답을 버린다', async () => {
    let resolve: (value: UsageReport) => void = () => {};
    usageMock.mockReturnValue(
      new Promise((r) => {
        resolve = r;
      }),
    );
    const { wrapper } = createNavigationHarness('/workspaces/lab1');
    const { unmount } = renderHook(() => useCurrentMonthUsage(), { wrapper });
    const signal = usageMock.mock.calls[0][0].signal;
    unmount();
    expect(signal?.aborted).toBe(true);
    resolve(report([lab1]));
    await flush();
  });
});
