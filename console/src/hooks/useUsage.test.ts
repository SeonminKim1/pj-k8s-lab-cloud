import { act, renderHook, waitFor } from '@testing-library/react';
import { createElement, useEffect, type ReactNode } from 'react';
import {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useNavigate,
  type NavigateFunction,
} from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { sessionRepository } from '../data/sessionRepository';
import { getUsage, type GetUsageRequest } from '../data/usageRepository';
import { AppError, ErrorCode } from '../errors/AppError';
import type { UsageState } from '../lib/usageReducer';
import type { UsageMonth, UsageReport } from '../types/usage';
import type { QuotaHandle } from './useQuota';
import { QuotaContext } from './useQuotaContext';
import { useUsage } from './useUsage';

vi.mock('../data/usageRepository', () => ({ getUsage: vi.fn() }));
vi.mock('../data/sessionRepository', () => ({
  sessionRepository: { read: vi.fn(), save: vi.fn(), clear: vi.fn() },
}));

const getUsageMock = vi.mocked(getUsage);
const readMock = vi.mocked(sessionRepository.read);
const clearMock = vi.mocked(sessionRepository.clear);

const december: UsageMonth = { year: 2026, month: 12 };
const november: UsageMonth = { year: 2026, month: 11 };
const october: UsageMonth = { year: 2026, month: 10 };

function report(month: UsageMonth): UsageReport {
  return {
    month,
    total: { usageMs: 0, amount: '0.00' },
    days: [],
    workspaces: [],
  };
}

/** 요청마다 응답을 직접 정하는 대기 요청. */
type Pending = {
  request: GetUsageRequest;
  resolve: (value: UsageReport) => void;
  reject: (error: unknown) => void;
};
let pending: Pending[] = [];

/** 요청의 달을 그대로 돌려주는 응답(달이 없으면 서버의 이번 달 12월). */
function respondWithRequestedMonth(): void {
  getUsageMock.mockImplementation(async (request) =>
    report(request.month ?? december),
  );
}

function holdRequests(): void {
  getUsageMock.mockImplementation(
    (request) =>
      new Promise<UsageReport>((resolve, reject) => {
        pending.push({ request, resolve, reject });
      }),
  );
}

const seen: { path: string; state: unknown }[] = [];
let navigate: NavigateFunction = () => undefined;

function Probe(): null {
  const location = useLocation();
  const navigateFn = useNavigate();
  useEffect(() => {
    navigate = navigateFn;
  }, [navigateFn]);
  useEffect(() => {
    seen.push({
      path: location.pathname + location.search,
      state: location.state,
    });
  }, [location]);
  return null;
}

function lastPath(): string | undefined {
  return seen.at(-1)?.path;
}

const QUOTA: QuotaHandle = { state: { status: 'loading' }, retry: () => {} };

/** 렌더마다 hook이 내놓은 view(effect가 돌기 전의 렌더까지 포함). */
let renders: UsageState[] = [];

function renderUsage(initialEntry: string) {
  function wrapper({ children }: { children: ReactNode }): ReactNode {
    return createElement(
      QuotaContext,
      { value: QUOTA },
      createElement(
        MemoryRouter,
        { initialEntries: [initialEntry] },
        createElement(Probe),
        createElement(
          Routes,
          null,
          createElement(Route, { path: '/usage', element: children }),
          createElement(Route, { path: '*', element: null }),
        ),
      ),
    );
  }
  return renderHook(
    () => {
      const handle = useUsage();
      renders.push(handle.view);
      return handle;
    },
    { wrapper },
  );
}

function requestedMonths(): (UsageMonth | null)[] {
  return getUsageMock.mock.calls.map(([request]) => request.month);
}

beforeEach(() => {
  // waitFor가 쓰는 타이머는 그대로 두고 Date만 바꾼다. 이번 달(한국 달)은 2026-12.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-15T00:00:00.000Z'));
  readMock.mockReturnValue({
    accessToken: 'tok',
    expiresAt: Date.now() + 60_000,
  });
  pending = [];
  renders = [];
  seen.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe('useUsage 고른 달', () => {
  it('month가 없으면 month 없이 요청하고 응답의 달을 보인다', async () => {
    respondWithRequestedMonth();
    const { result } = renderUsage('/usage');
    await waitFor(() => expect(result.current.view.status).toBe('ready'));
    expect(requestedMonths()).toEqual([null]);
    expect(getUsageMock.mock.calls[0][0].token).toBe('tok');
    expect(result.current.visibleMonth).toEqual(december);
    expect(result.current.canGoPrev).toBe(true);
    expect(result.current.canGoNext).toBe(false);
  });

  it('지난 달이면 그 달로 요청하고 다음 달로 갈 수 있다', async () => {
    respondWithRequestedMonth();
    const { result } = renderUsage('/usage?month=2026-11');
    // 응답 전에도 보일 달을 안다.
    expect(result.current.visibleMonth).toEqual(november);
    await waitFor(() => expect(result.current.view.status).toBe('ready'));
    expect(requestedMonths()).toEqual([november]);
    expect(result.current.canGoNext).toBe(true);
  });

  it.each([
    ['형식이 틀림', '/usage?month=2026-1'],
    ['이번 달 뒤', '/usage?month=2027-01'],
    ['빈 값', '/usage?month='],
  ])(
    '%s: month 없이 한 번만 요청하고 주소에서 지운다(replace)',
    async (_, entry) => {
      respondWithRequestedMonth();
      const { result } = renderUsage(entry);
      await waitFor(() => expect(lastPath()).toBe('/usage'));
      await waitFor(() => expect(result.current.view.status).toBe('ready'));
      expect(requestedMonths()).toEqual([null]);
      // replace라 뒤로 가도 틀린 주소로 돌아가지 않는다(앞 기록이 없다).
      act(() => navigate(-1));
      expect(lastPath()).toBe('/usage');
    },
  );

  it('다른 쿼리는 남기고 month만 지운다', async () => {
    respondWithRequestedMonth();
    renderUsage('/usage?x=1&month=bad');
    await waitFor(() => expect(lastPath()).toBe('/usage?x=1'));
  });

  it('반복된 month는 마지막 값을 쓴다', async () => {
    respondWithRequestedMonth();
    const { result } = renderUsage('/usage?month=bad&month=2026-11');
    await waitFor(() => expect(result.current.view.status).toBe('ready'));
    expect(requestedMonths()).toEqual([november]);
  });

  it('0001-01에서는 이전 달로 갈 수 없다', async () => {
    respondWithRequestedMonth();
    const { result } = renderUsage('/usage?month=0001-01');
    await waitFor(() => expect(result.current.view.status).toBe('ready'));
    expect(result.current.canGoPrev).toBe(false);
  });
});

describe('useUsage 이동', () => {
  it('이동 뒤 어느 렌더에서도 옛 달의 값을 내지 않는다', async () => {
    respondWithRequestedMonth();
    const { result } = renderUsage('/usage?month=2026-11');
    await waitFor(() => expect(result.current.view.status).toBe('ready'));
    const before = renders.length;
    act(() => result.current.goPrev());
    await waitFor(() => expect(result.current.view.status).toBe('ready'));
    const after = renders.slice(before);
    expect(after.length).toBeGreaterThan(0);
    for (const view of after) {
      if (view.status === 'ready') expect(view.report.month).toEqual(october);
      if (view.status === 'loading') expect(view.month).toEqual(october);
    }
  });

  it('뒤로 가기: 진행 중인 요청을 취소하고 URL의 달로 다시 불러온다', async () => {
    holdRequests();
    const { result } = renderUsage('/usage?month=2026-11');
    await waitFor(() => expect(pending).toHaveLength(1));
    await act(async () => pending[0].resolve(report(november)));
    act(() => result.current.goPrev());
    await waitFor(() => expect(pending).toHaveLength(2));
    act(() => navigate(-1));
    await waitFor(() => expect(pending).toHaveLength(3));
    expect(pending[1].request.signal?.aborted).toBe(true);
    expect(pending[2].request.month).toEqual(november);
  });

  it('이전 달: URL을 push하고, 바뀐 첫 렌더부터 옛 값을 내지 않는다', async () => {
    respondWithRequestedMonth();
    const { result } = renderUsage('/usage?month=2026-11');
    await waitFor(() => expect(result.current.view.status).toBe('ready'));

    act(() => result.current.goPrev());
    expect(result.current.view).toMatchObject({
      status: 'loading',
      month: october,
    });
    expect(lastPath()).toBe('/usage?month=2026-10');
    await waitFor(() => expect(result.current.view.status).toBe('ready'));
    expect(result.current.visibleMonth).toEqual(october);

    // push라 뒤로 가면 11월을 다시 불러온다.
    act(() => navigate(-1));
    expect(result.current.view).toMatchObject({
      status: 'loading',
      month: november,
    });
    await waitFor(() => expect(result.current.view.status).toBe('ready'));
    expect(requestedMonths()).toEqual([november, october, november]);
  });

  it('다음 달로 이번 달에 닿으면 다음 달 버튼이 꺼진다', async () => {
    respondWithRequestedMonth();
    const { result } = renderUsage('/usage?month=2026-11');
    await waitFor(() => expect(result.current.view.status).toBe('ready'));
    expect(result.current.nextIsLast).toBe(true);
    act(() => result.current.goNext());
    expect(lastPath()).toBe('/usage?month=2026-12');
    expect(result.current.canGoNext).toBe(false);
    expect(result.current.nextIsLast).toBe(false);
    // 꺼진 뒤 눌러도 이동하지 않는다.
    act(() => result.current.goNext());
    expect(lastPath()).toBe('/usage?month=2026-12');
  });

  it('두 달 전이면 다음 달이 마지막이 아니다', async () => {
    respondWithRequestedMonth();
    const { result } = renderUsage('/usage?month=2026-10');
    await waitFor(() => expect(result.current.view.status).toBe('ready'));
    expect(result.current.canGoNext).toBe(true);
    expect(result.current.nextIsLast).toBe(false);
  });

  it('브라우저 시계가 앞서면 다음 달은 서버가 알려 준 지금 달까지만 간다', async () => {
    // 브라우저는 2027-01, 서버는 `month` 없는 요청에 2026-12로 답한다.
    vi.setSystemTime(new Date('2027-01-15T00:00:00.000Z'));
    respondWithRequestedMonth();
    const { result } = renderUsage('/usage');
    await waitFor(() => expect(result.current.view.status).toBe('ready'));
    expect(result.current.visibleMonth).toEqual(december);
    expect(result.current.canGoNext).toBe(false);
    act(() => result.current.goPrev());
    await waitFor(() => expect(result.current.view.status).toBe('ready'));
    expect(result.current.visibleMonth).toEqual(november);
    expect(result.current.canGoNext).toBe(true);
    expect(result.current.nextIsLast).toBe(true);
  });

  it('화면을 연 채 달이 바뀌면 새로 고침으로 다음 달이 켜진다', async () => {
    respondWithRequestedMonth();
    const { result } = renderUsage('/usage');
    await waitFor(() => expect(result.current.view.status).toBe('ready'));
    act(() => result.current.goPrev());
    await waitFor(() => expect(result.current.view.status).toBe('ready'));
    act(() => result.current.goNext());
    await waitFor(() => expect(result.current.view.status).toBe('ready'));
    expect(lastPath()).toBe('/usage?month=2026-12');
    expect(result.current.canGoNext).toBe(false);
    vi.setSystemTime(new Date('2027-01-01T00:00:01.000Z'));
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.view.status).toBe('ready'));
    expect(result.current.canGoNext).toBe(true);
  });

  it('month 없는 주소에서 이전 달은 응답의 달 기준이다', async () => {
    respondWithRequestedMonth();
    const { result } = renderUsage('/usage');
    await waitFor(() => expect(result.current.view.status).toBe('ready'));
    act(() => result.current.goPrev());
    expect(lastPath()).toBe('/usage?month=2026-11');
  });

  it('달 연타: 옛 요청을 취소하고 늦게 온 옛 결과는 버린다', async () => {
    holdRequests();
    const { result } = renderUsage('/usage?month=2026-11');
    await waitFor(() => expect(pending).toHaveLength(1));
    act(() => result.current.goPrev());
    await waitFor(() => expect(pending).toHaveLength(2));
    expect(pending[0].request.signal?.aborted).toBe(true);

    await act(async () => pending[0].resolve(report(november)));
    expect(result.current.view).toMatchObject({
      status: 'loading',
      month: october,
    });
    await act(async () => pending[1].resolve(report(october)));
    expect(result.current.view.status).toBe('ready');
    expect(result.current.visibleMonth).toEqual(october);
  });
});

describe('useUsage 다시 불러오기·실패', () => {
  it('새로 고침은 진행 중인 요청을 취소하고 다시 보낸다', async () => {
    holdRequests();
    const { result } = renderUsage('/usage?month=2026-11');
    await waitFor(() => expect(pending).toHaveLength(1));
    act(() => result.current.reload());
    await waitFor(() => expect(pending).toHaveLength(2));
    expect(pending[0].request.signal?.aborted).toBe(true);
    expect(pending[1].request.month).toEqual(november);
  });

  it('month 없는 주소를 새로 고치는 동안 직전 응답의 달을 보인다', async () => {
    holdRequests();
    const { result } = renderUsage('/usage');
    await waitFor(() => expect(pending).toHaveLength(1));
    expect(result.current.visibleMonth).toBeNull();
    expect(result.current.canGoPrev).toBe(false);
    await act(async () => pending[0].resolve(report(december)));

    act(() => result.current.reload());
    expect(result.current.view.status).toBe('loading');
    expect(result.current.visibleMonth).toEqual(december);
  });

  it('실패하면 에러와 보일 달을 남기고, 다시 시도하면 불러온다', async () => {
    getUsageMock.mockRejectedValueOnce(new AppError(ErrorCode.NETWORK_ERROR));
    const { result } = renderUsage('/usage?month=2026-11');
    await waitFor(() => expect(result.current.view.status).toBe('error'));
    expect(result.current.view).toMatchObject({
      error: ErrorCode.NETWORK_ERROR,
      month: november,
    });
    // 실패 상태에서도 달을 옮길 수 있다.
    expect(result.current.canGoPrev).toBe(true);

    respondWithRequestedMonth();
    act(() => result.current.reload());
    expect(result.current.view.status).toBe('loading');
    await waitFor(() => expect(result.current.view.status).toBe('ready'));
  });

  it('모르는 에러는 UNKNOWN_ERROR로 보인다', async () => {
    getUsageMock.mockRejectedValueOnce(new Error('boom'));
    const { result } = renderUsage('/usage?month=2026-11');
    await waitFor(() => expect(result.current.view.status).toBe('error'));
    expect(result.current.view).toMatchObject({
      error: ErrorCode.UNKNOWN_ERROR,
    });
  });

  it('401이면 토큰을 지우고 원래 주소와 함께 로그인 화면으로', async () => {
    getUsageMock.mockRejectedValueOnce(
      new AppError(ErrorCode.AUTH_INVALID_TOKEN),
    );
    renderUsage('/usage?month=2026-11');
    await waitFor(() => expect(lastPath()).toBe('/login'));
    expect(clearMock).toHaveBeenCalled();
    expect(seen.at(-1)?.state).toEqual({
      from: '/usage?month=2026-11',
      notice: 'session_expired',
    });
  });

  it('세션이 없으면 요청하지 않고 로그인 화면으로', async () => {
    readMock.mockReturnValue(null);
    renderUsage('/usage?month=2026-11');
    await waitFor(() => expect(lastPath()).toBe('/login'));
    expect(getUsageMock).not.toHaveBeenCalled();
  });

  it('화면을 떠나면 요청을 취소한다', async () => {
    holdRequests();
    const { unmount } = renderUsage('/usage?month=2026-11');
    await waitFor(() => expect(pending).toHaveLength(1));
    unmount();
    expect(pending[0].request.signal?.aborted).toBe(true);
  });
});
