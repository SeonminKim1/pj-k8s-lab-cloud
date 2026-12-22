import { describe, expect, it } from 'vitest';
import { ErrorCode } from '../errors/AppError';
import type { UsageReport } from '../types/usage';
import {
  initialUsageState,
  pendingMonth,
  selectUsageView,
  usageReducer,
  usageRequestKey,
  visibleMonthOf,
  type UsageState,
} from './usageReducer';

const december = { year: 2026, month: 12 };
const november = { year: 2026, month: 11 };

const report: UsageReport = {
  month: december,
  total: { usageMs: 1, amount: '0.00' },
  days: [],
  workspaces: [],
};

const decemberKey = usageRequestKey('2026-12', 0);
const novemberKey = usageRequestKey('2026-11', 0);

function started(key: string, month = december): UsageState {
  return usageReducer(initialUsageState, { type: 'started', key, month });
}

describe('usageRequestKey', () => {
  it('달과 시도 횟수가 같을 때만 같다', () => {
    expect(usageRequestKey('2026-12', 0)).toBe(decemberKey);
    expect(usageRequestKey('2026-12', 1)).not.toBe(decemberKey);
    expect(usageRequestKey(null, 0)).not.toBe(decemberKey);
    expect(usageRequestKey(null, 0)).not.toBe(initialUsageState.key);
  });
});

describe('usageReducer', () => {
  it('시작 → 성공', () => {
    const state = usageReducer(started(decemberKey), {
      type: 'loaded',
      key: decemberKey,
      report,
    });
    expect(state).toEqual({ status: 'ready', key: decemberKey, report });
  });

  it('시작 → 실패는 보일 달을 남긴다', () => {
    const state = usageReducer(started(decemberKey), {
      type: 'failed',
      key: decemberKey,
      error: ErrorCode.NETWORK_ERROR,
    });
    expect(state).toEqual({
      status: 'error',
      key: decemberKey,
      month: december,
      error: ErrorCode.NETWORK_ERROR,
    });
  });

  it('새 시작은 이전 값을 지운다', () => {
    const ready = usageReducer(started(decemberKey), {
      type: 'loaded',
      key: decemberKey,
      report,
    });
    expect(
      usageReducer(ready, {
        type: 'started',
        key: novemberKey,
        month: november,
      }),
    ).toEqual({ status: 'loading', key: novemberKey, month: november });
  });

  it('보일 달을 모르는 시작', () => {
    const key = usageRequestKey(null, 0);
    const state = usageReducer(initialUsageState, {
      type: 'started',
      key,
      month: null,
    });
    expect(visibleMonthOf(state)).toBeNull();
  });

  it('다른 키의 결과는 버린다', () => {
    const loading = started(novemberKey, november);
    expect(
      usageReducer(loading, { type: 'loaded', key: decemberKey, report }),
    ).toBe(loading);
    expect(
      usageReducer(loading, {
        type: 'failed',
        key: decemberKey,
        error: ErrorCode.NETWORK_ERROR,
      }),
    ).toBe(loading);
  });
});

describe('selectUsageView', () => {
  it('키가 같으면 상태 그대로', () => {
    const state = started(decemberKey);
    expect(selectUsageView({ state, key: decemberKey, month: december })).toBe(
      state,
    );
  });

  it('키가 다르면 불러오는 중(옛 값을 내지 않는다)', () => {
    const ready = usageReducer(started(decemberKey), {
      type: 'loaded',
      key: decemberKey,
      report,
    });
    expect(
      selectUsageView({ state: ready, key: novemberKey, month: november }),
    ).toEqual({ status: 'loading', key: novemberKey, month: november });
  });
});

describe('visibleMonthOf', () => {
  it('응답이 있으면 응답의 달', () => {
    const ready = usageReducer(started(decemberKey, november), {
      type: 'loaded',
      key: decemberKey,
      report,
    });
    expect(visibleMonthOf(ready)).toEqual(december);
  });

  it('불러오는 중·실패는 상태가 아는 달', () => {
    expect(visibleMonthOf(started(novemberKey, november))).toEqual(november);
  });
});

describe('pendingMonth', () => {
  const serverKey = usageRequestKey(null, 0);
  const serverReady = usageReducer(
    usageReducer(initialUsageState, {
      type: 'started',
      key: serverKey,
      month: null,
    }),
    { type: 'loaded', key: serverKey, report },
  );

  it('URL의 달이 있으면 그 달', () => {
    expect(pendingMonth({ state: serverReady, month: november })).toEqual(
      november,
    );
  });

  it('month 없는 요청을 다시 부르면 직전 응답의 달', () => {
    expect(pendingMonth({ state: serverReady, month: null })).toEqual(december);
  });

  it('다른 달에서 month 없는 주소로 오면 모른다', () => {
    const ready = usageReducer(started(novemberKey, november), {
      type: 'loaded',
      key: novemberKey,
      report: { ...report, month: november },
    });
    expect(pendingMonth({ state: ready, month: null })).toBeNull();
  });

  it('처음 상태면 모른다', () => {
    expect(pendingMonth({ state: initialUsageState, month: null })).toBeNull();
  });
});
