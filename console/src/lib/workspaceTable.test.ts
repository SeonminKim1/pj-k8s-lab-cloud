import { describe, expect, it } from 'vitest';
import type {
  DesiredState,
  Workspace,
  WorkspaceStatus,
} from '../types/workspace';
import type { UsageWorkspace } from '../types/usage';
import type { WorkspaceSizeOption, WorkspaceSort } from '../types/workspace';
import {
  DEFAULT_SORT,
  filterWorkspaces,
  isDefaultFilter,
  logoOf,
  monthUsageCellOf,
  nextSort,
  parseSizeParam,
  parseSortParam,
  sizeCellOf,
  sizeLevel,
  sizeFilterOptions,
  sortParamOf,
  sortWorkspaces,
  usageSortValue,
  STATUS_SORT_RANK,
  matchesFilter,
  normalizeQuery,
  parseStatusFilter,
  priceCellOf,
  QUERY_MAX_LENGTH,
  rowActions,
} from './workspaceTable';
import { summarizeWorkspaces } from './workspaceSummary';

function ws(
  name: string,
  status: WorkspaceStatus,
  desiredState: DesiredState = 'running',
  size = 'small',
  url: string | null = 'http://lab.example/',
): Workspace {
  return {
    name,
    type: 'notebook',
    size,
    desiredState,
    status,
    reason: null,
    stopReason: null,
    url,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
  };
}

const prices = new Map([
  ['small', 100],
  ['medium', 1200],
]);

describe('logoOf', () => {
  it('notebook은 Jupyter 로고', () => {
    expect(logoOf('notebook')).toBe('jupyter');
  });

  it('그 밖의 종류는 표시 없음', () => {
    expect(logoOf('vscode')).toBeNull();
    expect(logoOf('')).toBeNull();
  });
});

describe('priceCellOf', () => {
  it.each<[string, Workspace, ReturnType<typeof priceCellOf>]>([
    ['모르는 status는 비운다', ws('a', 'unknown'), { kind: 'none' }],
    ['정리 중은 비운다', ws('a', 'deleting'), { kind: 'none' }],
    ['실패는 과금 없음', ws('a', 'failed'), { kind: 'free' }],
    [
      '중지됨은 과금 없음·파일 보존',
      ws('a', 'stopped', 'stopped'),
      { kind: 'freeKeepFiles' },
    ],
    [
      '시작 중(stopped + running)도 3행',
      ws('a', 'stopped', 'running'),
      { kind: 'freeKeepFiles' },
    ],
    [
      'running은 시간당 요금',
      ws('a', 'running', 'running', 'medium'),
      { kind: 'perHour', price: 1200 },
    ],
    [
      '중지 중이어도 running이면 시간당 요금',
      ws('a', 'running', 'stopped'),
      { kind: 'perHour', price: 100 },
    ],
    [
      '원하는 상태를 몰라도 running이면 시간당 요금',
      ws('a', 'running', 'unknown'),
      { kind: 'perHour', price: 100 },
    ],
    [
      'pending + 중지 요청은 과금 없음',
      ws('a', 'pending', 'stopped'),
      { kind: 'free' },
    ],
    [
      'pending은 단가와 준비되면 과금',
      ws('a', 'pending'),
      { kind: 'perHourPending', price: 100 },
    ],
  ])('%s', (_title, item, expected) => {
    expect(priceCellOf({ ws: item, prices })).toEqual(expected);
  });

  it('크기 목록을 모르면 running·pending은 비운다', () => {
    expect(priceCellOf({ ws: ws('a', 'running'), prices: null })).toEqual({
      kind: 'none',
    });
    expect(priceCellOf({ ws: ws('a', 'pending'), prices: null })).toEqual({
      kind: 'none',
    });
  });

  it('크기 목록을 몰라도 과금 없는 상태는 그대로 보인다', () => {
    expect(
      priceCellOf({ ws: ws('a', 'stopped', 'stopped'), prices: null }),
    ).toEqual({ kind: 'freeKeepFiles' });
    expect(priceCellOf({ ws: ws('a', 'failed'), prices: null })).toEqual({
      kind: 'free',
    });
  });

  it('크기 목록에 없는 크기면 비운다', () => {
    expect(
      priceCellOf({ ws: ws('a', 'running', 'running', 'huge'), prices }),
    ).toEqual({ kind: 'none' });
  });

  it('running 행의 단가 합이 사이드바 합계와 같다', () => {
    const items = [
      ws('a', 'running', 'running', 'small'),
      ws('b', 'running', 'stopped', 'medium'),
      ws('c', 'running', 'unknown', 'small'),
      ws('d', 'pending'),
      ws('e', 'stopped', 'stopped'),
      ws('f', 'failed'),
      ws('g', 'deleting'),
    ];
    const rowSum = items
      .map((item) => priceCellOf({ ws: item, prices }))
      .reduce(
        (sum, cell) => (cell.kind === 'perHour' ? sum + cell.price : sum),
        0,
      );
    expect(rowSum).toBe(summarizeWorkspaces({ items, prices }).pricePerHour);
  });
});

describe('parseStatusFilter', () => {
  it('없으면 all', () => {
    expect(parseStatusFilter(null)).toBe('all');
  });

  it.each(['running', 'pending', 'stopped', 'failed', 'deleting'] as const)(
    '%s는 그대로',
    (value) => {
      expect(parseStatusFilter(value)).toBe(value);
    },
  );

  it.each(['all', '', 'RUNNING', 'starting', 'unknown'])(
    '모르는 값 %j는 null',
    (value) => {
      expect(parseStatusFilter(value)).toBeNull();
    },
  );
});

describe('normalizeQuery', () => {
  it('앞뒤 공백을 빼고 소문자로', () => {
    expect(normalizeQuery('  Lab1 ')).toBe('lab1');
  });

  it(`${QUERY_MAX_LENGTH}자에서 자른다`, () => {
    expect(normalizeQuery('a'.repeat(QUERY_MAX_LENGTH + 5))).toHaveLength(
      QUERY_MAX_LENGTH,
    );
  });
});

describe('matchesFilter', () => {
  const lab = ws('my-lab', 'running');

  it('빈 검색과 전체는 모두 맞는다', () => {
    expect(matchesFilter(lab, { query: '', status: 'all', size: null })).toBe(
      true,
    );
    expect(
      matchesFilter(lab, { query: '   ', status: 'all', size: null }),
    ).toBe(true);
  });

  it('이름에 들어 있으면 맞는다(대소문자·앞뒤 공백 무시)', () => {
    expect(
      matchesFilter(lab, { query: ' LAB ', status: 'all', size: null }),
    ).toBe(true);
    expect(
      matchesFilter(lab, { query: 'y-l', status: 'all', size: null }),
    ).toBe(true);
    expect(
      matchesFilter(lab, { query: 'other', status: 'all', size: null }),
    ).toBe(false);
  });

  it.each<[string, Workspace, boolean]>([
    ['준비 중', ws('a', 'pending'), true],
    ['시작 중', ws('a', 'stopped', 'running'), true],
    ['실행 중', ws('a', 'running'), false],
  ])('준비 중 필터: %s → %s', (_title, item, expected) => {
    expect(
      matchesFilter(item, { query: '', status: 'pending', size: null }),
    ).toBe(expected);
  });

  it.each<[string, Workspace, boolean]>([
    ['중지 중', ws('a', 'running', 'stopped'), true],
    ['중지 중(pending + 중지 요청)', ws('a', 'pending', 'stopped'), true],
    ['중지됨', ws('a', 'stopped', 'stopped'), true],
    ['시작 중', ws('a', 'stopped', 'running'), false],
  ])('중지 필터: %s → %s', (_title, item, expected) => {
    expect(
      matchesFilter(item, { query: '', status: 'stopped', size: null }),
    ).toBe(expected);
  });

  it('실행 중·실패·삭제 중 필터는 그 표시 상태만', () => {
    expect(
      matchesFilter(ws('a', 'running'), {
        query: '',
        status: 'running',
        size: null,
      }),
    ).toBe(true);
    expect(
      matchesFilter(ws('a', 'running', 'stopped'), {
        query: '',
        status: 'running',
        size: null,
      }),
    ).toBe(false);
    expect(
      matchesFilter(ws('a', 'failed'), {
        query: '',
        status: 'failed',
        size: null,
      }),
    ).toBe(true);
    expect(
      matchesFilter(ws('a', 'deleting'), {
        query: '',
        status: 'deleting',
        size: null,
      }),
    ).toBe(true);
  });

  it('알 수 없음은 전체에만 들어간다', () => {
    const unknown = ws('a', 'running', 'unknown');
    expect(
      matchesFilter(unknown, { query: '', status: 'all', size: null }),
    ).toBe(true);
    expect(
      matchesFilter(unknown, { query: '', status: 'running', size: null }),
    ).toBe(false);
  });

  it('검색과 필터를 모두 만족해야 한다', () => {
    expect(
      matchesFilter(lab, { query: 'lab', status: 'stopped', size: null }),
    ).toBe(false);
  });
});

describe('filterWorkspaces', () => {
  it('서버 순서를 지킨다', () => {
    const items = [
      ws('b-lab', 'running'),
      ws('x', 'running'),
      ws('a-lab', 'running'),
    ];
    expect(
      filterWorkspaces(items, { query: 'lab', status: 'all', size: null }).map(
        (item) => item.name,
      ),
    ).toEqual(['b-lab', 'a-lab']);
  });
});

describe('isDefaultFilter', () => {
  it('공백 검색과 전체는 기본값', () => {
    expect(isDefaultFilter({ query: '  ', status: 'all', size: null })).toBe(
      true,
    );
    expect(isDefaultFilter({ query: 'a', status: 'all', size: null })).toBe(
      false,
    );
    expect(isDefaultFilter({ query: '', status: 'failed', size: null })).toBe(
      false,
    );
  });
});

describe('rowActions', () => {
  it('원하는 상태 running: 주 버튼 열기, 메뉴 중지·삭제', () => {
    expect(rowActions(ws('a', 'running'), false)).toEqual({
      primary: { action: 'open', availability: 'enabled' },
      menu: [
        { action: 'stop', availability: 'enabled' },
        { action: 'delete', availability: 'enabled' },
      ],
    });
  });

  it('준비 중이면 열기는 꺼진다', () => {
    expect(rowActions(ws('a', 'pending'), false).primary).toEqual({
      action: 'open',
      availability: 'disabled',
    });
  });

  it('원하는 상태 stopped: 주 버튼 시작, 메뉴 삭제', () => {
    expect(rowActions(ws('a', 'stopped', 'stopped'), false)).toEqual({
      primary: { action: 'start', availability: 'enabled' },
      menu: [{ action: 'delete', availability: 'enabled' }],
    });
  });

  it('원하는 상태를 모르면 열기·삭제 모두 꺼지고 중지는 없다', () => {
    expect(rowActions(ws('a', 'running', 'unknown'), false)).toEqual({
      primary: { action: 'open', availability: 'disabled' },
      menu: [{ action: 'delete', availability: 'disabled' }],
    });
  });

  it('처리 중이면 모두 꺼진다', () => {
    expect(rowActions(ws('a', 'running'), true)).toEqual({
      primary: { action: 'open', availability: 'disabled' },
      menu: [
        { action: 'stop', availability: 'disabled' },
        { action: 'delete', availability: 'disabled' },
      ],
    });
  });

  it('삭제 중이면 메뉴가 꺼진다', () => {
    expect(rowActions(ws('a', 'deleting'), false).menu).toEqual([
      { action: 'stop', availability: 'disabled' },
      { action: 'delete', availability: 'disabled' },
    ]);
  });
});

describe('크기 거르기', () => {
  it('고른 크기와 정확히 같은 항목만 맞는다', () => {
    const filter = { query: '', status: 'all', size: 'small' } as const;
    expect(matchesFilter(ws('a', 'running', 'running', 'small'), filter)).toBe(
      true,
    );
    expect(
      matchesFilter(ws('a', 'running', 'running', 'small-x'), filter),
    ).toBe(false);
  });

  it('크기를 고르면 기본값이 아니다', () => {
    expect(isDefaultFilter({ query: '', status: 'all', size: 'small' })).toBe(
      false,
    );
  });
});

describe('parseSizeParam', () => {
  it('없으면 모든 크기, 지우지 않는다', () => {
    expect(parseSizeParam(null)).toEqual({ value: null, shouldClear: false });
  });

  it('크기 이름은 그대로', () => {
    expect(parseSizeParam('small')).toEqual({
      value: 'small',
      shouldClear: false,
    });
    expect(parseSizeParam('a'.repeat(63)).shouldClear).toBe(false);
  });

  it('빈 값·64자 이상은 모든 크기로 보고 지운다', () => {
    expect(parseSizeParam('')).toEqual({ value: null, shouldClear: true });
    expect(parseSizeParam('a'.repeat(64))).toEqual({
      value: null,
      shouldClear: true,
    });
  });
});

describe('sizeFilterOptions', () => {
  it('API 순서 → 목록에만 있는 크기 이름순 → 없는 고른 값', () => {
    expect(
      sizeFilterOptions({
        apiSizes: ['small', 'medium', 'large'],
        itemSizes: ['xl', 'medium', 'big', 'xl'],
        selected: 'zzz',
      }),
    ).toEqual(['small', 'medium', 'large', 'big', 'xl', 'zzz']);
  });

  it('크기 목록을 모르면 목록 항목의 크기만 이름순', () => {
    expect(
      sizeFilterOptions({
        apiSizes: null,
        itemSizes: ['small', 'large', 'small'],
        selected: null,
      }),
    ).toEqual(['large', 'small']);
  });

  it('고른 값이 이미 있으면 더하지 않는다', () => {
    expect(
      sizeFilterOptions({
        apiSizes: ['small'],
        itemSizes: [],
        selected: 'small',
      }),
    ).toEqual(['small']);
  });
});

describe('parseSortParam·sortParamOf', () => {
  it.each(['name', '-name', 'status', '-status', 'usage', '-usage', 'created'])(
    '%s는 읽고 다시 같은 값으로 쓴다',
    (value) => {
      const parsed = parseSortParam(value);
      expect(parsed.shouldClear).toBe(false);
      expect(sortParamOf(parsed.value)).toBe(value);
    },
  );

  it('없으면 기본(최신순), 쿼리에서 뺀다', () => {
    expect(parseSortParam(null)).toEqual({
      value: DEFAULT_SORT,
      shouldClear: false,
    });
    expect(sortParamOf(DEFAULT_SORT)).toBeNull();
  });

  // `price`는 042 전의 요금 열이라 지금은 모르는 값이다.
  it.each(['-created', '', 'size', '-', '--name', 'Name', 'price', '-price'])(
    '%j는 기본으로 보고 지운다',
    (value) => {
      expect(parseSortParam(value)).toEqual({
        value: DEFAULT_SORT,
        shouldClear: true,
      });
    },
  );
});

describe('nextSort', () => {
  it('다른 열은 처음 방향: 이번 달 사용만 내림', () => {
    expect(nextSort(DEFAULT_SORT, 'name')).toEqual({
      column: 'name',
      direction: 'asc',
    });
    expect(nextSort(DEFAULT_SORT, 'status')).toEqual({
      column: 'status',
      direction: 'asc',
    });
    expect(nextSort(DEFAULT_SORT, 'usage')).toEqual({
      column: 'usage',
      direction: 'desc',
    });
    expect(nextSort({ column: 'name', direction: 'asc' }, 'created')).toEqual(
      DEFAULT_SORT,
    );
  });

  it('같은 열은 방향을 바꾸고, 만든 시각 오름에서 누르면 기본으로', () => {
    expect(nextSort({ column: 'name', direction: 'asc' }, 'name')).toEqual({
      column: 'name',
      direction: 'desc',
    });
    const oldest = nextSort(DEFAULT_SORT, 'created');
    expect(oldest).toEqual({ column: 'created', direction: 'asc' });
    expect(nextSort(oldest, 'created')).toEqual(DEFAULT_SORT);
  });
});

describe('STATUS_SORT_RANK', () => {
  it('봐야 할 순서', () => {
    expect(STATUS_SORT_RANK).toEqual({
      failed: 1,
      pending: 2,
      starting: 2,
      running: 3,
      stopping: 4,
      stopped: 5,
      deleting: 6,
      unknown: 7,
    });
  });
});

describe('sortWorkspaces', () => {
  function at(item: Workspace, iso: string): Workspace {
    return { ...item, createdAt: new Date(iso) };
  }
  function names(items: readonly Workspace[], sort: WorkspaceSort): string[] {
    return sortWorkspaces({ items, sort, usages }).map((item) => item.name);
  }

  // a·b만 이번 달 사용이 있다. 금액은 문자열로 비교하면 "100.00" < "9.00"이라 틀린다.
  const usages: UsageWorkspace[] = [
    {
      name: 'a',
      firstDate: '2026-12-01',
      lastDate: '2026-12-04',
      usageMs: 60_000,
      amount: '9.00',
    },
    {
      name: 'b',
      firstDate: '2026-12-04',
      lastDate: '2026-12-04',
      usageMs: 60_000,
      amount: '100.00',
    },
  ];
  const items = [
    at(ws('c', 'stopped', 'stopped'), '2026-12-03T00:00:00.000Z'),
    at(ws('a', 'running', 'running', 'medium'), '2026-12-01T00:00:00.000Z'),
    at(ws('d', 'failed'), '2026-12-02T00:00:00.000Z'),
    at(ws('b', 'running'), '2026-12-04T00:00:00.000Z'),
  ];

  it('이름 오름·내림', () => {
    expect(names(items, { column: 'name', direction: 'asc' })).toEqual([
      'a',
      'b',
      'c',
      'd',
    ]);
    expect(names(items, { column: 'name', direction: 'desc' })).toEqual([
      'd',
      'c',
      'b',
      'a',
    ]);
  });

  it('상태 오름은 실패 먼저, 내림은 반대', () => {
    expect(names(items, { column: 'status', direction: 'asc' })).toEqual([
      'd',
      'b',
      'a',
      'c',
    ]);
    expect(names(items, { column: 'status', direction: 'desc' })).toEqual([
      'c',
      'b',
      'a',
      'd',
    ]);
  });

  it('같은 값은 방향과 상관없이 만든 시각 최신 → 이름 오름', () => {
    const same = [
      at(ws('y', 'stopped', 'stopped'), '2026-12-01T00:00:00.000Z'),
      at(ws('x', 'stopped', 'stopped'), '2026-12-01T00:00:00.000Z'),
      at(ws('z', 'stopped', 'stopped'), '2026-12-02T00:00:00.000Z'),
    ];
    expect(names(same, { column: 'status', direction: 'asc' })).toEqual([
      'z',
      'x',
      'y',
    ]);
    expect(names(same, { column: 'status', direction: 'desc' })).toEqual([
      'z',
      'x',
      'y',
    ]);
  });

  it('이번 달 사용 내림은 금액 큰 것부터(정수 비교), 0끼리는 최신순', () => {
    expect(names(items, { column: 'usage', direction: 'desc' })).toEqual([
      'b',
      'a',
      'c',
      'd',
    ]);
    expect(names(items, { column: 'usage', direction: 'asc' })).toEqual([
      'c',
      'd',
      'a',
      'b',
    ]);
  });

  it('사용량을 모르면 모두 0이라 최신순', () => {
    expect(
      sortWorkspaces({
        items,
        sort: { column: 'usage', direction: 'desc' },
        usages: null,
      }).map((item) => item.name),
    ).toEqual(['b', 'c', 'd', 'a']);
  });

  it('만든 시각: 기본은 최신순, 오름은 오래된 순이고 같은 밀리초는 이름 오름', () => {
    expect(names(items, DEFAULT_SORT)).toEqual(['b', 'c', 'd', 'a']);
    const tie = [
      at(ws('n', 'running'), '2026-12-01T00:00:00.000Z'),
      at(ws('m', 'running'), '2026-12-01T00:00:00.000Z'),
    ];
    expect(names(tie, { column: 'created', direction: 'asc' })).toEqual([
      'm',
      'n',
    ]);
    expect(names(tie, DEFAULT_SORT)).toEqual(['m', 'n']);
  });

  it('입력 배열을 바꾸지 않는다', () => {
    const before = items.map((item) => item.name);
    names(items, { column: 'name', direction: 'asc' });
    expect(items.map((item) => item.name)).toEqual(before);
  });
});

function sizeOption(size: string, cpuMillicores: number, gib: number) {
  const option: WorkspaceSizeOption = {
    size,
    cpuMillicores,
    memoryBytes: gib * 1024 ** 3,
    storageBytes: 10 * 1024 ** 3,
    pricePerHour: 100,
  };
  return [size, option] as const;
}

describe('sizeCellOf', () => {
  const sizes = new Map([
    sizeOption('small', 500, 1),
    sizeOption('medium', 1000, 2),
    sizeOption('large', 2000, 4),
  ]);

  it('목록 순서까지 채운 막대와 사양', () => {
    expect(sizeCellOf({ size: 'small', sizes })).toEqual({
      name: 'small',
      level: { filled: 1, total: 3 },
      spec: '0.5 vCPU · 1 GiB',
    });
    expect(sizeCellOf({ size: 'medium', sizes })).toEqual({
      name: 'medium',
      level: { filled: 2, total: 3 },
      spec: '1 vCPU · 2 GiB',
    });
    expect(sizeCellOf({ size: 'large', sizes }).level).toEqual({
      filled: 3,
      total: 3,
    });
  });

  it('크기 목록을 모르면 이름만', () => {
    expect(sizeCellOf({ size: 'medium', sizes: null })).toEqual({
      name: 'medium',
      level: null,
      spec: null,
    });
  });

  it('목록에 없는 크기(옛 프리셋)는 이름만', () => {
    expect(sizeCellOf({ size: 'xlarge', sizes })).toEqual({
      name: 'xlarge',
      level: null,
      spec: null,
    });
  });
});

describe('monthUsageCellOf', () => {
  it('사용량을 모르면 "—"만', () => {
    expect(monthUsageCellOf(null)).toEqual({ amount: '—', detail: null });
  });

  it('고른 항목 0개면 0.00원·0분', () => {
    expect(monthUsageCellOf({ kind: 'none' })).toEqual({
      amount: '0.00원',
      detail: '0분',
    });
  });

  it('고른 항목 1개면 금액과 사용 시간', () => {
    expect(
      monthUsageCellOf({
        kind: 'one',
        amount: '1820.35',
        usageMs: (18 * 60 + 12) * 60_000 + 59_000,
      }),
    ).toEqual({ amount: '1,820.35원', detail: '18시간 12분' });
  });

  it('고른 항목 2개 이상이면 "—"와 사용량 화면 안내', () => {
    expect(monthUsageCellOf({ kind: 'ambiguous' })).toEqual({
      amount: '—',
      detail: '사용량 화면에서 확인',
    });
  });
});

describe('usageSortValue', () => {
  const target = {
    name: 'lab-a',
    createdAt: new Date('2026-12-10T05:00:00.000Z'),
  };
  function usage(
    name: string,
    firstDate: string,
    amount: string,
  ): UsageWorkspace {
    return { name, firstDate, lastDate: '2026-12-20', usageMs: 60_000, amount };
  }

  it('고른 항목 1개면 그 금액(1/100원)', () => {
    expect(
      usageSortValue({
        ws: target,
        usages: [usage('lab-a', '2026-12-10', '1820.35')],
      }),
    ).toBe(182035n);
  });

  it('사용량을 모르거나 0개·2개 이상이면 0', () => {
    expect(usageSortValue({ ws: target, usages: null })).toBe(0n);
    expect(usageSortValue({ ws: target, usages: [] })).toBe(0n);
    // 만든 날 이전에 시작한 항목은 지운 같은 이름이라 고르지 않는다.
    expect(
      usageSortValue({
        ws: target,
        usages: [usage('lab-a', '2026-12-01', '99.00')],
      }),
    ).toBe(0n);
    expect(
      usageSortValue({
        ws: target,
        usages: [
          usage('lab-a', '2026-12-10', '1.00'),
          usage('lab-a', '2026-12-11', '2.00'),
        ],
      }),
    ).toBe(0n);
  });
});

describe('sizeLevel', () => {
  const order = ['small', 'medium', 'large'];

  it('목록 순서까지 채운다(1부터)', () => {
    expect(sizeLevel({ size: 'small', order })).toEqual({
      filled: 1,
      total: 3,
    });
    expect(sizeLevel({ size: 'large', order })).toEqual({
      filled: 3,
      total: 3,
    });
  });

  it('목록에 없는 크기면 null', () => {
    expect(sizeLevel({ size: 'xlarge', order })).toBeNull();
    expect(sizeLevel({ size: 'small', order: [] })).toBeNull();
  });
});
