import { describe, expect, it } from 'vitest';
import type { Quota, QuotaState } from '../types/quota';
import type { Workspace } from '../types/workspace';
import {
  sidebarCountOnlyLine,
  sidebarQuotaLines,
  QUOTA_REFRESH_MS,
  initialQuotaState,
  quotaCard,
  quotaCards,
  quotaReducer,
  shouldFetchQuota,
  workspaceFingerprint,
} from './quota';

const GIB = 1024 ** 3;
const MIB = 1024 ** 2;

function workspace(overrides: Partial<Workspace> = {}): Workspace {
  return {
    name: 'ml-practice',
    type: 'notebook',
    size: 'small',
    desiredState: 'running',
    status: 'running',
    reason: null,
    stopReason: null,
    url: null,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    ...overrides,
  };
}

const quota: Quota = {
  workspaces: { used: 3, limit: 10 },
  cpuMillicores: { used: 1500, limit: 2000 },
  memoryBytes: { used: 3 * GIB, limit: 4 * GIB },
};

describe('workspaceFingerprint', () => {
  const a = workspace({ name: 'a' });
  const b = workspace({
    name: 'b',
    status: 'stopped',
    desiredState: 'stopped',
  });

  it('순서와 상관없이 같다', () => {
    expect(workspaceFingerprint([a, b])).toBe(workspaceFingerprint([b, a]));
  });

  it('빈 목록도 값이 있다', () => {
    expect(workspaceFingerprint([])).toBe(workspaceFingerprint([]));
    expect(workspaceFingerprint([])).not.toBe(workspaceFingerprint([a]));
  });

  it.each([
    ['항목 추가', [a, b, workspace({ name: 'c' })]],
    ['항목 삭제', [a]],
    ['status 변화', [a, { ...b, status: 'pending' as const }]],
    ['desiredState 변화', [a, { ...b, desiredState: 'running' as const }]],
  ])('%s이면 바뀐다', (_label, items) => {
    expect(workspaceFingerprint(items)).not.toBe(workspaceFingerprint([a, b]));
  });

  it('쿼터와 무관한 필드(url, reason)는 보지 않는다', () => {
    expect(workspaceFingerprint([{ ...a, url: 'https://x/' }])).toBe(
      workspaceFingerprint([a]),
    );
  });
});

describe('shouldFetchQuota', () => {
  const base = {
    hasValue: true,
    lastFingerprint: 'fp',
    fingerprint: 'fp',
    lastSentAt: 1_000_000,
  };

  it('값이 없으면 늘 부른다', () => {
    expect(
      shouldFetchQuota({ ...base, hasValue: false, now: base.lastSentAt }),
    ).toBe(true);
  });

  it('기록이 없으면 부른다', () => {
    expect(
      shouldFetchQuota({ ...base, lastFingerprint: null, now: 1_000_000 }),
    ).toBe(true);
    expect(
      shouldFetchQuota({ ...base, lastSentAt: null, now: 1_000_000 }),
    ).toBe(true);
  });

  it('지문이 바뀌면 30초 전이어도 부른다', () => {
    expect(
      shouldFetchQuota({ ...base, fingerprint: 'other', now: 1_000_001 }),
    ).toBe(true);
  });

  it('보낸 시각 기준 29.9초는 부르지 않고 30초는 부른다', () => {
    expect(
      shouldFetchQuota({
        ...base,
        now: base.lastSentAt + QUOTA_REFRESH_MS - 100,
      }),
    ).toBe(false);
    expect(
      shouldFetchQuota({ ...base, now: base.lastSentAt + QUOTA_REFRESH_MS }),
    ).toBe(true);
  });

  it('목록 응답 간격이 30초 + 지연이면 매번 부른다', () => {
    // 보낸 시각 = 목록 응답 시각. 다음 목록 응답은 30초 + 요청 시간 뒤에 온다.
    let lastSentAt = 0;
    for (let tick = 1; tick <= 5; tick += 1) {
      const now = lastSentAt + QUOTA_REFRESH_MS + 150;
      expect(shouldFetchQuota({ ...base, lastSentAt, now })).toBe(true);
      lastSentAt = now;
    }
  });
});

describe('quotaReducer', () => {
  const ready: QuotaState = { status: 'ready', quota };

  it('처음은 불러오는 중', () => {
    expect(initialQuotaState).toEqual({ status: 'loading' });
  });

  it('성공하면 값을 바꾼다', () => {
    const next = { ...quota, workspaces: { used: 4, limit: 10 } };
    expect(
      quotaReducer(initialQuotaState, { type: 'succeeded', quota }),
    ).toEqual(ready);
    expect(quotaReducer(ready, { type: 'succeeded', quota: next })).toEqual({
      status: 'ready',
      quota: next,
    });
  });

  it('값이 없으면 준비 중·실패로 간다', () => {
    expect(quotaReducer(initialQuotaState, { type: 'notReady' })).toEqual({
      status: 'notReady',
    });
    expect(quotaReducer(initialQuotaState, { type: 'failed' })).toEqual({
      status: 'failed',
    });
    expect(quotaReducer({ status: 'failed' }, { type: 'notReady' })).toEqual({
      status: 'notReady',
    });
  });

  it('값이 있으면 준비 중·실패·다시 시도에도 그대로 둔다', () => {
    for (const type of ['notReady', 'failed', 'retried'] as const) {
      expect(quotaReducer(ready, { type })).toBe(ready);
    }
  });

  it('다시 시도는 값이 없을 때 불러오는 중으로 돌린다', () => {
    expect(quotaReducer({ status: 'failed' }, { type: 'retried' })).toEqual({
      status: 'loading',
    });
    expect(quotaReducer({ status: 'notReady' }, { type: 'retried' })).toEqual({
      status: 'loading',
    });
    expect(quotaReducer(initialQuotaState, { type: 'retried' })).toBe(
      initialQuotaState,
    );
  });
});

describe('quotaCard', () => {
  it('Workspace: 남으면 몇 개 더 만들 수 있는지', () => {
    expect(quotaCard('workspaces', { used: 9, limit: 10 })).toEqual({
      used: '9',
      limit: '10개',
      ratio: 0.9,
      reached: false,
      message: '1개 더 만들 수 있어요',
    });
  });

  it('Workspace: 닿거나 넘으면 더 만들 수 없음, 막대는 100%에서 자른다', () => {
    expect(quotaCard('workspaces', { used: 10, limit: 10 })).toMatchObject({
      ratio: 1,
      reached: true,
      message: '더 만들 수 없어요',
    });
    expect(quotaCard('workspaces', { used: 12, limit: 10 })).toMatchObject({
      used: '12',
      ratio: 1,
      reached: true,
      message: '더 만들 수 없어요',
    });
  });

  it('CPU: 단위를 한 번만 쓰고 남은 양을 알린다', () => {
    expect(quotaCard('cpu', { used: 1500, limit: 2000 })).toEqual({
      used: '1.5',
      limit: '2 vCPU',
      ratio: 0.75,
      reached: false,
      message: '0.5 vCPU 남음',
    });
  });

  it('CPU: 넘치면 한도에 닿은 문장', () => {
    expect(quotaCard('cpu', { used: 2500, limit: 2000 })).toMatchObject({
      used: '2.5',
      ratio: 1,
      reached: true,
      message:
        '한도에 닿았어요. 실행 중인 workspace를 중지해야 새로 켤 수 있어요',
    });
  });

  it('메모리: 단위가 같으면 빼고, 다르면 둘 다 붙인다', () => {
    expect(
      quotaCard('memory', { used: 3 * GIB, limit: 4 * GIB }),
    ).toMatchObject({ used: '3', limit: '4 GiB', message: '1 GiB 남음' });
    expect(
      quotaCard('memory', { used: 512 * MIB, limit: 4 * GIB }),
    ).toMatchObject({
      used: '512 MiB',
      limit: '4 GiB',
      message: '3.5 GiB 남음',
    });
  });

  it('limit이 0이면 0으로 나누지 않고 100%, 닿음', () => {
    for (const kind of ['workspaces', 'cpu', 'memory'] as const) {
      const view = quotaCard(kind, { used: 0, limit: 0 });
      expect(view.ratio).toBe(1);
      expect(view.reached).toBe(true);
    }
  });

  it('메모리 사용량 0은 단위 없이 "0"(한도와 단위가 달라도)', () => {
    expect(quotaCard('memory', { used: 0, limit: 4 * GIB })).toMatchObject({
      used: '0',
      limit: '4 GiB',
    });
  });

  it('사용량 0이면 막대 0', () => {
    expect(quotaCard('cpu', { used: 0, limit: 2000 })).toMatchObject({
      used: '0',
      ratio: 0,
      reached: false,
      message: '2 vCPU 남음',
    });
  });
});

describe('quotaCards', () => {
  it('Workspace, CPU, 메모리 순서', () => {
    expect(quotaCards(quota).map((card) => card.kind)).toEqual([
      'workspaces',
      'cpu',
      'memory',
    ]);
  });
});

describe('sidebarQuotaLines', () => {
  const GIB = 1024 ** 3;
  const quota: Quota = {
    workspaces: { used: 10, limit: 10 },
    cpuMillicores: { used: 500, limit: 2000 },
    memoryBytes: { used: 4 * GIB, limit: 4 * GIB },
  };

  it('Workspace·CPU·메모리 순서의 짧은 라벨과 "사용량 / 한도". Workspace 한도는 숫자만', () => {
    expect(
      sidebarQuotaLines(quota).map(({ label, used, limit }) => [
        label,
        used,
        limit,
      ]),
    ).toEqual([
      ['Workspace', '10', '10'],
      ['CPU', '0.5', '2 vCPU'],
      ['메모리', '4', '4 GiB'],
    ]);
  });

  it('한도에 닿은 줄만 reached이고 비율은 카드와 같다', () => {
    expect(
      sidebarQuotaLines(quota).map(({ reached, ratio }) => [reached, ratio]),
    ).toEqual([
      [true, 1],
      [false, 0.25],
      [true, 1],
    ]);
  });
});

describe('sidebarCountOnlyLine', () => {
  it('쿼터를 모르면 Workspace 개수만이고 한도·막대가 없다', () => {
    expect(sidebarCountOnlyLine(3)).toEqual({
      label: 'Workspace',
      used: '3',
      limit: null,
      ratio: null,
      reached: false,
    });
  });
});
