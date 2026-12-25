import { describe, expect, it } from 'vitest';
import type { Quota, QuotaState } from '../types/quota';
import type { WorkspaceSizeOption, WorkspaceSummary } from '../types/workspace';
import {
  CAPACITY_FULL_TEXT,
  CAPACITY_NO_LIMIT_TEXT,
  CAPACITY_NOT_READY_TEXT,
  CAPACITY_UNKNOWN_TEXT,
  WORKSPACE_LIMIT_REACHED_TEXT,
  WORKSPACE_NO_LIMIT_TEXT,
  capacityBySize,
  capacityGuideView,
  remainingCapacity,
} from './workspaceCapacity';

const GIB = 1024 ** 3;

function size(
  name: string,
  cpuMillicores: number,
  memoryBytes: number,
): WorkspaceSizeOption {
  return {
    size: name,
    cpuMillicores,
    memoryBytes,
    storageBytes: 5 * GIB,
    pricePerHour: 100,
  };
}

// 백엔드 프리셋(`SIZE_PRESETS`)과 기본 한도(2 vCPU, 4 GiB) 그대로.
const SIZES = [
  size('small', 500, 1 * GIB),
  size('medium', 1000, 2 * GIB),
  size('large', 2000, 4 * GIB),
];

function quota({
  cpuUsed = 0,
  memoryUsed = 0,
  cpuLimit = 2000,
  memoryLimit = 4 * GIB,
  wsUsed = 0,
  wsLimit = 10,
}: {
  cpuUsed?: number;
  memoryUsed?: number;
  cpuLimit?: number;
  memoryLimit?: number;
  wsUsed?: number;
  wsLimit?: number;
} = {}): Quota {
  return {
    workspaces: { used: wsUsed, limit: wsLimit },
    cpuMillicores: { used: cpuUsed, limit: cpuLimit },
    memoryBytes: { used: memoryUsed, limit: memoryLimit },
  };
}

const ready = (q: Quota): QuotaState => ({ status: 'ready', quota: q });
const NO_RUNNING: WorkspaceSummary = { total: 0, running: 0, pricePerHour: 0 };

describe('remainingCapacity', () => {
  it('한도에서 사용량을 뺀다', () => {
    expect(
      remainingCapacity(quota({ cpuUsed: 500, memoryUsed: 1 * GIB })),
    ).toEqual({ cpuMillicores: 1500, memoryBytes: 3 * GIB });
  });

  it('사용량이 한도보다 크면 0에서 자른다(한도를 줄인 경우)', () => {
    expect(
      remainingCapacity(quota({ cpuUsed: 3000, memoryUsed: 5 * GIB })),
    ).toEqual({ cpuMillicores: 0, memoryBytes: 0 });
  });
});

describe('capacityBySize', () => {
  it('기본 한도에 small 하나가 실행 중이면 small 3개 · medium 1개 · large 0개다(PRD 완료 기준)', () => {
    const remain = remainingCapacity(
      quota({ cpuUsed: 500, memoryUsed: 1 * GIB }),
    );
    expect(capacityBySize(remain, SIZES)).toEqual([
      { size: 'small', count: 3 },
      { size: 'medium', count: 1 },
      { size: 'large', count: 0 },
    ]);
  });

  it('CPU와 메모리 중 먼저 닿는 쪽으로 센다', () => {
    // CPU로는 small 4개지만 메모리로는 1개.
    expect(
      capacityBySize({ cpuMillicores: 2000, memoryBytes: 1 * GIB }, SIZES),
    ).toEqual([
      { size: 'small', count: 1 },
      { size: 'medium', count: 0 },
      { size: 'large', count: 0 },
    ]);
  });

  it('한도가 0이면 모두 0개다', () => {
    const remain = remainingCapacity(quota({ cpuLimit: 0, memoryLimit: 0 }));
    expect(capacityBySize(remain, SIZES).map((c) => c.count)).toEqual([
      0, 0, 0,
    ]);
  });

  it('요청이 0인 자원은 개수를 막지 않고, 둘 다 0이면 제한 없음(null)이다', () => {
    const remain = { cpuMillicores: 1000, memoryBytes: 0 };
    expect(
      capacityBySize(remain, [size('cpuOnly', 500, 0), size('free', 0, 0)]),
    ).toEqual([
      { size: 'cpuOnly', count: 2 },
      { size: 'free', count: null },
    ]);
  });

  it('크기 목록 순서를 지킨다', () => {
    const reversed = [...SIZES].reverse();
    expect(
      capacityBySize(
        { cpuMillicores: 2000, memoryBytes: 4 * GIB },
        reversed,
      ).map((c) => c.size),
    ).toEqual(['large', 'medium', 'small']);
  });
});

describe('capacityGuideView 실행 여유', () => {
  it('쿼터와 크기를 알면 크기별 개수와 남은 한도 보조 줄이다', () => {
    const view = capacityGuideView({
      quota: ready(quota({ cpuUsed: 500, memoryUsed: 1 * GIB })),
      sizes: SIZES,
      summary: NO_RUNNING,
    });
    expect(view.capacity).toEqual({
      kind: 'sizes',
      parts: [
        { text: 'small 3개', strong: true },
        { text: 'medium 1개', strong: true },
        { text: 'large 0개', strong: false },
      ],
      remaining: '남은 동시 실행 한도 1.5 vCPU · 3 GiB 기준이에요.',
    });
  });

  it('제한 없는 크기는 "<size> 제한 없음"이다', () => {
    const view = capacityGuideView({
      quota: ready(quota()),
      sizes: [size('free', 0, 0)],
      summary: NO_RUNNING,
    });
    expect(view.capacity).toMatchObject({
      parts: [{ text: 'free 제한 없음', strong: true }],
    });
  });

  it('모든 크기가 0개면 안내 문장 쪽이고 보조 줄(0)은 남긴다', () => {
    const view = capacityGuideView({
      quota: ready(quota({ cpuUsed: 2000, memoryUsed: 4 * GIB })),
      sizes: SIZES,
      summary: NO_RUNNING,
    });
    expect(view.capacity).toEqual({
      kind: 'full',
      text: CAPACITY_FULL_TEXT,
      remaining: '남은 동시 실행 한도 0 vCPU · 0 MiB 기준이에요.',
    });
    expect(CAPACITY_FULL_TEXT).toBe(
      '지금은 더 실행할 수 없어요. 실행 중인 workspace를 중지하면 자리가 생겨요.',
    );
  });

  it('모두 0개인데 쓰는 것이 없으면(실행 한도 0) 중지 안내 대신 한도 없음 안내다', () => {
    const view = capacityGuideView({
      quota: ready(quota({ cpuLimit: 0, memoryLimit: 0 })),
      sizes: SIZES,
      summary: NO_RUNNING,
    });
    expect(view.capacity).toMatchObject({
      kind: 'full',
      text: CAPACITY_NO_LIMIT_TEXT,
    });
    expect(CAPACITY_NO_LIMIT_TEXT).toBe(
      '실행 한도가 없어 지금은 실행할 수 없어요. 관리자에게 문의해 주세요.',
    );
  });

  it('실행 중은 없어도 시작 중인 것이 한도를 쓰면 중지 안내다(쿼터는 끝나지 않은 Pod를 센다)', () => {
    const view = capacityGuideView({
      quota: ready(quota({ cpuUsed: 2000, memoryUsed: 4 * GIB })),
      sizes: SIZES,
      summary: NO_RUNNING,
    });
    expect(view.capacity).toMatchObject({ text: CAPACITY_FULL_TEXT });
  });

  it('크기 목록이 비어 있으면 "모두 0개"가 아니라 확인하지 못함이다', () => {
    const view = capacityGuideView({
      quota: ready(quota()),
      sizes: [],
      summary: NO_RUNNING,
    });
    expect(view.capacity).toEqual({
      kind: 'message',
      text: CAPACITY_UNKNOWN_TEXT,
    });
  });

  it.each<[string, QuotaState, readonly WorkspaceSizeOption[] | null, string]>([
    ['ready · 크기 없음', ready(quota()), null, CAPACITY_UNKNOWN_TEXT],
    [
      'loading · 크기 있음',
      { status: 'loading' },
      SIZES,
      CAPACITY_UNKNOWN_TEXT,
    ],
    ['loading · 크기 없음', { status: 'loading' }, null, CAPACITY_UNKNOWN_TEXT],
    ['failed · 크기 있음', { status: 'failed' }, SIZES, CAPACITY_UNKNOWN_TEXT],
    ['failed · 크기 없음', { status: 'failed' }, null, CAPACITY_UNKNOWN_TEXT],
    [
      'notReady · 크기 있음',
      { status: 'notReady' },
      SIZES,
      CAPACITY_NOT_READY_TEXT,
    ],
    [
      'notReady · 크기 없음',
      { status: 'notReady' },
      null,
      CAPACITY_NOT_READY_TEXT,
    ],
  ])('%s → 안내 한 줄', (_, quotaState, sizes, text) => {
    expect(
      capacityGuideView({ quota: quotaState, sizes, summary: NO_RUNNING })
        .capacity,
    ).toEqual({ kind: 'message', text });
  });

  it('문구는 SPEC 그대로다', () => {
    expect(CAPACITY_UNKNOWN_TEXT).toBe('아직 확인하지 못했어요.');
    expect(CAPACITY_NOT_READY_TEXT).toBe('계정을 준비하고 있어요.');
  });
});

describe('capacityGuideView 요약 줄', () => {
  it('쿼터를 알면 used / limit개와 실행 중·시간당이다', () => {
    const view = capacityGuideView({
      quota: ready(quota({ wsUsed: 3 })),
      sizes: SIZES,
      summary: { total: 3, running: 1, pricePerHour: 120 },
    });
    expect(view.summary).toEqual([
      'Workspace 3 / 10개',
      '실행 중 1개',
      '시간당 120원',
    ]);
  });

  it('실행 중이 없으면 사이드바와 같은 "과금 중인 workspace 없음"이다', () => {
    const view = capacityGuideView({
      quota: ready(quota({ wsUsed: 2 })),
      sizes: SIZES,
      summary: { total: 2, running: 0, pricePerHour: 0 },
    });
    expect(view.summary).toEqual([
      'Workspace 2 / 10개',
      '과금 중인 workspace 없음',
    ]);
  });

  it('단가 합계를 모르면 시간당을 뺀다', () => {
    const view = capacityGuideView({
      quota: ready(quota({ wsUsed: 1 })),
      sizes: null,
      summary: { total: 1, running: 1, pricePerHour: null },
    });
    expect(view.summary).toEqual(['Workspace 1 / 10개', '실행 중 1개']);
  });

  it('개수 한도에 닿으면 삭제 안내를 붙인다', () => {
    expect(
      capacityGuideView({
        quota: ready(quota({ wsUsed: 10 })),
        sizes: SIZES,
        summary: { total: 10, running: 0, pricePerHour: 0 },
      }).summary.at(-1),
    ).toBe(WORKSPACE_LIMIT_REACHED_TEXT);
    expect(WORKSPACE_LIMIT_REACHED_TEXT).toBe(
      '더 만들려면 쓰지 않는 workspace를 삭제하세요',
    );
  });

  it('개수 한도가 0이고 지울 것이 없으면 만들 수 없다고만 한다', () => {
    expect(
      capacityGuideView({
        quota: ready(quota({ wsUsed: 0, wsLimit: 0 })),
        sizes: SIZES,
        summary: NO_RUNNING,
      }).summary,
    ).toEqual([
      'Workspace 0 / 0개',
      '과금 중인 workspace 없음',
      WORKSPACE_NO_LIMIT_TEXT,
    ]);
    expect(WORKSPACE_NO_LIMIT_TEXT).toBe('새로 만들 수 없어요');
  });

  it.each<[string, QuotaState]>([
    ['loading', { status: 'loading' }],
    ['notReady', { status: 'notReady' }],
    ['failed', { status: 'failed' }],
  ])('쿼터가 %s면 목록 개수 n개다(한도 안내 없음)', (_, quotaState) => {
    const view = capacityGuideView({
      quota: quotaState,
      sizes: SIZES,
      summary: { total: 4, running: 0, pricePerHour: 0 },
    });
    expect(view.summary).toEqual(['Workspace 4개', '과금 중인 workspace 없음']);
  });
});
