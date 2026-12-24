import { describe, expect, it } from 'vitest';
import type {
  DesiredState,
  Workspace,
  WorkspaceStatus,
} from '../types/workspace';
import {
  filterWorkspaces,
  isDefaultFilter,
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
    expect(matchesFilter(lab, { query: '', status: 'all' })).toBe(true);
    expect(matchesFilter(lab, { query: '   ', status: 'all' })).toBe(true);
  });

  it('이름에 들어 있으면 맞는다(대소문자·앞뒤 공백 무시)', () => {
    expect(matchesFilter(lab, { query: ' LAB ', status: 'all' })).toBe(true);
    expect(matchesFilter(lab, { query: 'y-l', status: 'all' })).toBe(true);
    expect(matchesFilter(lab, { query: 'other', status: 'all' })).toBe(false);
  });

  it.each<[string, Workspace, boolean]>([
    ['준비 중', ws('a', 'pending'), true],
    ['시작 중', ws('a', 'stopped', 'running'), true],
    ['실행 중', ws('a', 'running'), false],
  ])('준비 중 필터: %s → %s', (_title, item, expected) => {
    expect(matchesFilter(item, { query: '', status: 'pending' })).toBe(
      expected,
    );
  });

  it.each<[string, Workspace, boolean]>([
    ['중지 중', ws('a', 'running', 'stopped'), true],
    ['중지 중(pending + 중지 요청)', ws('a', 'pending', 'stopped'), true],
    ['중지됨', ws('a', 'stopped', 'stopped'), true],
    ['시작 중', ws('a', 'stopped', 'running'), false],
  ])('중지 필터: %s → %s', (_title, item, expected) => {
    expect(matchesFilter(item, { query: '', status: 'stopped' })).toBe(
      expected,
    );
  });

  it('실행 중·실패·삭제 중 필터는 그 표시 상태만', () => {
    expect(
      matchesFilter(ws('a', 'running'), { query: '', status: 'running' }),
    ).toBe(true);
    expect(
      matchesFilter(ws('a', 'running', 'stopped'), {
        query: '',
        status: 'running',
      }),
    ).toBe(false);
    expect(
      matchesFilter(ws('a', 'failed'), { query: '', status: 'failed' }),
    ).toBe(true);
    expect(
      matchesFilter(ws('a', 'deleting'), { query: '', status: 'deleting' }),
    ).toBe(true);
  });

  it('알 수 없음은 전체에만 들어간다', () => {
    const unknown = ws('a', 'running', 'unknown');
    expect(matchesFilter(unknown, { query: '', status: 'all' })).toBe(true);
    expect(matchesFilter(unknown, { query: '', status: 'running' })).toBe(
      false,
    );
  });

  it('검색과 필터를 모두 만족해야 한다', () => {
    expect(matchesFilter(lab, { query: 'lab', status: 'stopped' })).toBe(false);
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
      filterWorkspaces(items, { query: 'lab', status: 'all' }).map(
        (item) => item.name,
      ),
    ).toEqual(['b-lab', 'a-lab']);
  });
});

describe('isDefaultFilter', () => {
  it('공백 검색과 전체는 기본값', () => {
    expect(isDefaultFilter({ query: '  ', status: 'all' })).toBe(true);
    expect(isDefaultFilter({ query: 'a', status: 'all' })).toBe(false);
    expect(isDefaultFilter({ query: '', status: 'failed' })).toBe(false);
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
