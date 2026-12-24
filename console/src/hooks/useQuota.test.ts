import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getQuota } from '../data/quotaRepository';
import { sessionRepository } from '../data/sessionRepository';
import { AppError, ErrorCode } from '../errors/AppError';
import { QUOTA_REFRESH_MS } from '../lib/quota';
import { createNavigationHarness } from '../test/navigationHarness';
import type { Quota } from '../types/quota';
import type { Workspace, WorkspaceStatus } from '../types/workspace';
import { useQuota, type UseQuotaInput } from './useQuota';

vi.mock('../data/quotaRepository', () => ({ getQuota: vi.fn() }));
vi.mock('../data/sessionRepository', () => ({
  sessionRepository: { read: vi.fn(), save: vi.fn(), clear: vi.fn() },
}));

const quotaMock = vi.mocked(getQuota);
const readMock = vi.mocked(sessionRepository.read);
const clearMock = vi.mocked(sessionRepository.clear);

const START = new Date('2026-12-24T00:00:00.000Z').getTime();

function quota(used = 3): Quota {
  return {
    workspaces: { used, limit: 10 },
    cpuMillicores: { used: 500, limit: 2000 },
    memoryBytes: { used: 1024 ** 3, limit: 4 * 1024 ** 3 },
  };
}

function ws(name: string, status: WorkspaceStatus = 'running'): Workspace {
  return {
    name,
    type: 'notebook',
    size: 'small',
    desiredState: status === 'stopped' ? 'stopped' : 'running',
    status,
    reason: null,
    stopReason: null,
    url: null,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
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

/** 경과 시간만 옮긴다(타이머는 쓰지 않는다). */
function advance(ms: number): void {
  vi.setSystemTime(Date.now() + ms);
}

function setup(initial: UseQuotaInput = { load: 'loading', items: [] }) {
  const harness = createNavigationHarness('/usage');
  const view = renderHook((props: UseQuotaInput) => useQuota(props), {
    wrapper: harness.wrapper,
    initialProps: initial,
  });
  /** 목록 폴링의 성공 응답 하나(새 배열). */
  const respond = (items: Workspace[]): void => {
    view.rerender({ load: 'ready', items: [...items] });
  };
  return { ...view, ...harness, respond };
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(START);
  readMock.mockReturnValue({ accessToken: 'tok', expiresAt: START + 1e9 });
});
afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  quotaMock.mockReset();
});

describe('useQuota 부르는 때', () => {
  it('처음 열릴 때 한 번 부른다(목록 전이어도)', async () => {
    quotaMock.mockResolvedValue(quota());
    const { result } = setup();
    expect(result.current.state).toEqual({ status: 'loading' });
    await flush();
    expect(quotaMock).toHaveBeenCalledTimes(1);
    expect(quotaMock).toHaveBeenCalledWith({
      token: 'tok',
      signal: expect.any(AbortSignal),
    });
    expect(result.current.state).toEqual({ status: 'ready', quota: quota() });
  });

  it('목록이 ready가 아니면 items가 바뀌어도 부르지 않는다', async () => {
    quotaMock.mockResolvedValue(quota());
    const { rerender } = setup();
    await flush();
    rerender({ load: 'loading', items: [] });
    rerender({ load: 'failed', items: [] });
    await flush();
    expect(quotaMock).toHaveBeenCalledTimes(1);
  });

  it('목록 응답 규칙: 지문이 같고 30초 전이면 넘기고, 바뀌거나 30초가 지나면 부른다', async () => {
    quotaMock.mockResolvedValue(quota());
    const { respond } = setup();
    await flush();
    // 처음 요청은 목록 전이라 지문이 없다 → 첫 목록 응답에서 한 번 더 부른다.
    respond([ws('a')]);
    await flush();
    expect(quotaMock).toHaveBeenCalledTimes(2);

    advance(5_000);
    respond([ws('a')]);
    await flush();
    expect(quotaMock).toHaveBeenCalledTimes(2);

    advance(5_000);
    respond([ws('a', 'stopped')]);
    await flush();
    expect(quotaMock).toHaveBeenCalledTimes(3);

    advance(QUOTA_REFRESH_MS - 100);
    respond([ws('a', 'stopped')]);
    await flush();
    expect(quotaMock).toHaveBeenCalledTimes(3);

    advance(100);
    respond([ws('a', 'stopped')]);
    await flush();
    expect(quotaMock).toHaveBeenCalledTimes(4);
  });

  it('같은 배열이 다시 오면(실패 응답) 부르지 않는다', async () => {
    quotaMock.mockResolvedValue(quota());
    const items = [ws('a')];
    const { rerender } = setup({ load: 'ready', items });
    await flush();
    advance(QUOTA_REFRESH_MS * 2);
    rerender({ load: 'ready', items });
    await flush();
    expect(quotaMock).toHaveBeenCalledTimes(1);
  });

  it('요청이 진행 중이면 목록 응답에서 새로 보내지 않는다', async () => {
    const first = deferred<Quota>();
    quotaMock.mockReturnValueOnce(first.promise).mockResolvedValue(quota(4));
    const { respond, result } = setup();
    respond([ws('a')]);
    respond([ws('a'), ws('b')]);
    await flush();
    expect(quotaMock).toHaveBeenCalledTimes(1);
    first.resolve(quota(3));
    await flush();
    expect(result.current.state).toEqual({ status: 'ready', quota: quota(3) });
    // 진행 중에 바뀐 목록은 다음 응답에서 맞춘다(기록된 지문이 없거나 다르다).
    respond([ws('a'), ws('b')]);
    await flush();
    expect(quotaMock).toHaveBeenCalledTimes(2);
    expect(result.current.state).toEqual({ status: 'ready', quota: quota(4) });
  });
});

describe('useQuota 기록 시점', () => {
  it('지문은 보낼 때의 값으로 기록한다(진행 중에 바뀐 목록은 다음 응답에서 다시 부른다)', async () => {
    const first = deferred<Quota>();
    quotaMock.mockReturnValueOnce(first.promise).mockResolvedValue(quota(4));
    const { respond } = setup({ load: 'ready', items: [ws('a')] });
    await flush();
    respond([ws('a'), ws('b')]);
    await flush();
    expect(quotaMock).toHaveBeenCalledTimes(1);
    first.resolve(quota(3));
    await flush();
    respond([ws('a'), ws('b')]);
    await flush();
    expect(quotaMock).toHaveBeenCalledTimes(2);
  });

  it('30초는 받은 시각이 아니라 보낸 시각부터 센다', async () => {
    const first = deferred<Quota>();
    quotaMock.mockReturnValueOnce(first.promise).mockResolvedValue(quota());
    const { respond } = setup({ load: 'ready', items: [ws('a')] });
    await flush();
    advance(20_000);
    first.resolve(quota());
    await flush();
    // 받은 뒤로는 10초지만 보낸 뒤로는 30초다.
    advance(QUOTA_REFRESH_MS - 20_000);
    respond([ws('a')]);
    await flush();
    expect(quotaMock).toHaveBeenCalledTimes(2);
  });
});

describe('useQuota 실패와 다시 시도', () => {
  it('tenant_not_ready면 준비 중, 다음 목록 응답에서 다시 부른다', async () => {
    quotaMock
      .mockRejectedValueOnce(new AppError(ErrorCode.TENANT_NOT_READY))
      .mockResolvedValue(quota());
    const { result, respond } = setup();
    await flush();
    expect(result.current.state).toEqual({ status: 'notReady' });
    respond([]);
    await flush();
    expect(quotaMock).toHaveBeenCalledTimes(2);
    expect(result.current.state).toEqual({ status: 'ready', quota: quota() });
  });

  it('그 밖의 실패면 failed, 값이 있으면 그대로 둔다', async () => {
    quotaMock
      .mockRejectedValueOnce(new AppError(ErrorCode.NETWORK_ERROR))
      .mockResolvedValueOnce(quota())
      .mockRejectedValue(new AppError(ErrorCode.UNKNOWN_ERROR));
    const { result, respond } = setup();
    await flush();
    expect(result.current.state).toEqual({ status: 'failed' });
    respond([ws('a')]);
    await flush();
    expect(result.current.state).toEqual({ status: 'ready', quota: quota() });
    respond([ws('a', 'stopped')]);
    await flush();
    expect(quotaMock).toHaveBeenCalledTimes(3);
    expect(result.current.state).toEqual({ status: 'ready', quota: quota() });
  });

  it('실패는 기록하지 않아 값이 있어도 다음 바뀐 응답에서 다시 부른다', async () => {
    quotaMock
      .mockResolvedValueOnce(quota(1))
      .mockRejectedValueOnce(new AppError(ErrorCode.NETWORK_ERROR))
      .mockResolvedValue(quota(2));
    const { result, respond } = setup({ load: 'ready', items: [ws('a')] });
    await flush();
    respond([ws('a'), ws('b')]);
    await flush();
    expect(result.current.state).toEqual({ status: 'ready', quota: quota(1) });
    advance(1_000);
    respond([ws('a'), ws('b')]);
    await flush();
    expect(quotaMock).toHaveBeenCalledTimes(3);
    expect(result.current.state).toEqual({ status: 'ready', quota: quota(2) });
  });

  it('다시 시도는 불러오는 중으로 돌리고 진행 중 요청을 취소한 뒤 다시 부른다', async () => {
    const first = deferred<Quota>();
    quotaMock
      .mockRejectedValueOnce(new AppError(ErrorCode.NETWORK_ERROR))
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue(quota(5));
    const { result } = setup();
    await flush();
    expect(result.current.state).toEqual({ status: 'failed' });

    act(() => result.current.retry());
    expect(result.current.state).toEqual({ status: 'loading' });
    await flush();
    const firstSignal = quotaMock.mock.calls[1][0].signal;

    act(() => result.current.retry());
    await flush();
    expect(firstSignal?.aborted).toBe(true);
    expect(quotaMock).toHaveBeenCalledTimes(3);
    first.resolve(quota(1));
    await flush();
    expect(result.current.state).toEqual({ status: 'ready', quota: quota(5) });
  });

  it('언마운트하면 취소하고 늦은 응답은 버린다', async () => {
    const first = deferred<Quota>();
    quotaMock.mockReturnValue(first.promise);
    const { unmount, result } = setup();
    await flush();
    const signal = quotaMock.mock.calls[0][0].signal;
    unmount();
    expect(signal?.aborted).toBe(true);
    first.resolve(quota());
    await flush();
    expect(result.current.state).toEqual({ status: 'loading' });
  });

  it('401이면 토큰을 지우고 로그인 화면으로 보낸다', async () => {
    quotaMock.mockRejectedValue(new AppError(ErrorCode.AUTH_INVALID_TOKEN));
    const { result, location } = setup();
    await flush();
    expect(clearMock).toHaveBeenCalled();
    expect(location().path).toBe('/login');
    expect(result.current.state).toEqual({ status: 'loading' });
  });

  it('세션이 없으면 부르지 않고 로그인 화면으로 보낸다', async () => {
    readMock.mockReturnValue(null);
    const { location } = setup();
    await flush();
    expect(quotaMock).not.toHaveBeenCalled();
    expect(location().path).toBe('/login');
  });
});
