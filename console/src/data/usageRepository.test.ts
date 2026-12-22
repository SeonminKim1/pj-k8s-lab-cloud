import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError, ErrorCode } from '../errors/AppError';
import { requestJson } from './apiClient';
import { getUsage } from './usageRepository';

vi.mock('./apiClient', () => ({ requestJson: vi.fn() }));

const requestMock = vi.mocked(requestJson);

const HOUR_MS = 3_600_000;

type RawDay = { date: string; usage_ms: number; amount: string };

/** 2026-02(28일)의 응답. 2일에 1.5시간, 3일에 1시간. */
function body(): {
  month: string;
  total: { usage_ms: number; amount: string };
  days: RawDay[];
  workspaces: Record<string, unknown>[];
} {
  const days: RawDay[] = Array.from({ length: 28 }, (_, index) => ({
    date: `2026-02-${String(index + 1).padStart(2, '0')}`,
    usage_ms: 0,
    amount: '0.00',
  }));
  days[1] = { date: '2026-02-02', usage_ms: 1.5 * HOUR_MS, amount: '150.00' };
  days[2] = { date: '2026-02-03', usage_ms: HOUR_MS, amount: '100.00' };
  return {
    month: '2026-02',
    total: { usage_ms: 2.5 * HOUR_MS, amount: '250.00' },
    days,
    workspaces: [
      {
        name: 'ml-practice',
        first_date: '2026-02-02',
        last_date: '2026-02-03',
        usage_ms: 2.5 * HOUR_MS,
        amount: '250.00',
      },
    ],
  };
}

const february = { year: 2026, month: 2 };

beforeEach(() => {
  requestMock.mockReset();
});

async function expectUnknown(promise: Promise<unknown>): Promise<void> {
  await expect(promise).rejects.toBeInstanceOf(AppError);
  await expect(promise).rejects.toMatchObject({
    code: ErrorCode.UNKNOWN_ERROR.code,
  });
}

describe('getUsage 요청', () => {
  it('달을 쿼리에 싣고 토큰·signal을 넘긴다', async () => {
    requestMock.mockResolvedValue(body());
    const signal = new AbortController().signal;
    await getUsage({ token: 'tok', month: february, signal });
    expect(requestMock).toHaveBeenCalledWith({
      method: 'GET',
      path: '/usage?month=2026-02',
      token: 'tok',
      signal,
    });
  });

  it('달이 null이면 쿼리 없이 보낸다', async () => {
    requestMock.mockResolvedValue(body());
    await getUsage({ token: 'tok', month: null });
    expect(requestMock).toHaveBeenCalledWith(
      expect.objectContaining({ path: '/usage' }),
    );
  });

  it('응답을 좁혀 돌려준다', async () => {
    requestMock.mockResolvedValue(body());
    const report = await getUsage({ token: 'tok', month: february });
    expect(report.month).toEqual(february);
    expect(report.total).toEqual({ usageMs: 2.5 * HOUR_MS, amount: '250.00' });
    expect(report.days).toHaveLength(28);
    expect(report.days[1]).toEqual({
      date: '2026-02-02',
      usageMs: 1.5 * HOUR_MS,
      amount: '150.00',
    });
    expect(report.workspaces).toEqual([
      {
        name: 'ml-practice',
        firstDate: '2026-02-02',
        lastDate: '2026-02-03',
        usageMs: 2.5 * HOUR_MS,
        amount: '250.00',
      },
    ]);
  });

  it('달 없이 보내면 응답의 달을 쓴다', async () => {
    requestMock.mockResolvedValue(body());
    const report = await getUsage({ token: 'tok', month: null });
    expect(report.month).toEqual(february);
  });

  it('더 있는 필드는 무시한다', async () => {
    const raw = { ...body(), extra: 1 };
    raw.workspaces[0] = { ...raw.workspaces[0], uid: 'x' };
    requestMock.mockResolvedValue(raw);
    const report = await getUsage({ token: 'tok', month: february });
    expect(report.workspaces[0]).not.toHaveProperty('uid');
  });

  it('안 쓴 달: 빈 workspaces', async () => {
    const raw = body();
    raw.days = raw.days.map((day) => ({ ...day, usage_ms: 0, amount: '0.00' }));
    raw.total = { usage_ms: 0, amount: '0.00' };
    raw.workspaces = [];
    requestMock.mockResolvedValue(raw);
    const report = await getUsage({ token: 'tok', month: february });
    expect(report.workspaces).toEqual([]);
  });

  it.each([[ErrorCode.AUTH_INVALID_TOKEN], [ErrorCode.NETWORK_ERROR]])(
    'apiClient 에러($code)는 그대로 넘긴다',
    async (detail) => {
      const error = new AppError(detail);
      requestMock.mockRejectedValue(error);
      await expect(getUsage({ token: 'tok', month: february })).rejects.toBe(
        error,
      );
    },
  );
});

describe('getUsage 응답 검사', () => {
  type Raw = ReturnType<typeof body>;
  const cases: [string, (raw: Raw) => unknown][] = [
    ['본문이 객체가 아님', () => []],
    ['month 없음', (raw) => ({ ...raw, month: undefined })],
    ['month 형식이 틀림', (raw) => ({ ...raw, month: '2026-2' })],
    ['요청한 달과 다른 달', (raw) => ({ ...raw, month: '2026-03' })],
    ['total 없음', (raw) => ({ ...raw, total: null })],
    [
      'usage_ms가 소수',
      (raw) => ({ ...raw, total: { usage_ms: 1.5, amount: '0.00' } }),
    ],
    [
      'usage_ms가 음수',
      (raw) => ({ ...raw, total: { usage_ms: -1, amount: '0.00' } }),
    ],
    [
      'usage_ms가 문자열',
      (raw) => ({ ...raw, total: { usage_ms: '9000000', amount: '250.00' } }),
    ],
    [
      'amount가 숫자',
      (raw) => ({ ...raw, total: { usage_ms: 9_000_000, amount: 250 } }),
    ],
    [
      'amount가 한 자리 소수',
      (raw) => ({ ...raw, total: { usage_ms: 9_000_000, amount: '250.0' } }),
    ],
    ['days가 배열이 아님', (raw) => ({ ...raw, days: {} })],
    ['days가 하루 모자람', (raw) => ({ ...raw, days: raw.days.slice(1) })],
    [
      'days가 하루 많음',
      (raw) => ({
        ...raw,
        days: [
          ...raw.days,
          { date: '2026-02-29', usage_ms: 0, amount: '0.00' },
        ],
      }),
    ],
    [
      'days 순서가 바뀜',
      (raw) => {
        const days = [...raw.days];
        [days[0], days[1]] = [days[1], days[0]];
        return { ...raw, days };
      },
    ],
    [
      '날짜의 amount 형식이 틀림',
      (raw) => {
        const days = [...raw.days];
        days[1] = { ...days[1], amount: '150' };
        return { ...raw, days };
      },
    ],
    [
      'total.usage_ms가 일별 합과 다름',
      (raw) => ({ ...raw, total: { usage_ms: 1, amount: '250.00' } }),
    ],
    ['workspaces가 배열이 아님', (raw) => ({ ...raw, workspaces: null })],
    [
      'workspace 이름 없음',
      (raw) => ({ ...raw, workspaces: [{ ...raw.workspaces[0], name: 1 }] }),
    ],
    [
      'first_date가 다른 달',
      (raw) => ({
        ...raw,
        workspaces: [{ ...raw.workspaces[0], first_date: '2026-01-31' }],
      }),
    ],
    [
      'last_date가 없는 날짜',
      (raw) => ({
        ...raw,
        workspaces: [{ ...raw.workspaces[0], last_date: '2026-02-29' }],
      }),
    ],
    [
      'first_date > last_date',
      (raw) => ({
        ...raw,
        workspaces: [
          {
            ...raw.workspaces[0],
            first_date: '2026-02-03',
            last_date: '2026-02-02',
          },
        ],
      }),
    ],
    [
      'workspace의 amount 형식이 틀림',
      (raw) => ({
        ...raw,
        workspaces: [{ ...raw.workspaces[0], amount: '-1.00' }],
      }),
    ],
  ];

  it.each(cases)('%s → UNKNOWN_ERROR', async (_, mutate) => {
    requestMock.mockResolvedValue(mutate(body()));
    await expectUnknown(getUsage({ token: 'tok', month: february }));
  });

  it('달 없이 보냈어도 응답 달의 날짜 수로 검사한다', async () => {
    requestMock.mockResolvedValue({ ...body(), month: '2026-03' });
    await expectUnknown(getUsage({ token: 'tok', month: null }));
  });
});
