import type { MonthUsageSelection, UsageWorkspace } from '../types/usage';
import type {
  DisplayStatus,
  MonthUsageCellView,
  PriceCell,
  RowActions,
  SizeCellView,
  SizeLevelView,
  Workspace,
  WorkspaceSizeOption,
  WorkspaceSort,
  WorkspaceLogo,
  WorkspaceSortColumn,
  WorkspaceStatusFilter,
} from '../types/workspace';
import { selectMonthUsage } from './monthUsageSelection';
import { amountCents, formatAmount, formatDuration } from './usageFormat';
import { availableActions, toDisplayStatus } from './workspaceStatus';
import { formatBytes, formatCpu } from './workspaceSizeFormat';

/** 검색어 최대 길이(SPEC "검색·필터"). URL에서 읽을 때 자르고 검색칸의 `maxLength`도 같다. */
export const QUERY_MAX_LENGTH = 200;

/** 이름 앞 종류 표시(041 SPEC "이름 칸"): `notebook`은 Jupyter 로고, 그 밖의 종류는 표시 없음. */
export function logoOf(type: string): WorkspaceLogo | null {
  return type === 'notebook' ? 'jupyter' : null;
}

/** `priceCellOf`의 입력. */
export type PriceCellInput = {
  ws: Pick<Workspace, 'status' | 'desiredState' | 'size'>;
  /** 크기별 시간당 단가. 크기 목록을 아직 받지 못했거나 실패했으면 null. */
  prices: ReadonlyMap<string, number> | null;
};

/**
 * 요금 칸(026 SPEC "요금 칸" 1~7행, 위에서부터 처음 맞는 줄). 042부터 목록 표는 쓰지 않고 상세 화면(027)만 쓴다. 과금 여부는 표시 상태가 아니라 서버 `status`로
 * 정한다. 그래서 `running` 행의 단가 합이 사이드바 합계(`summarizeWorkspaces`)와 같다.
 */
export function priceCellOf({ ws, prices }: PriceCellInput): PriceCell {
  const { status, desiredState } = ws;
  if (status === 'unknown' || status === 'deleting') return { kind: 'none' };
  if (status === 'failed') return { kind: 'free' };
  if (status === 'stopped') return { kind: 'freeKeepFiles' };
  const price = prices?.get(ws.size);
  if (price === undefined) return { kind: 'none' };
  if (status === 'running') return { kind: 'perHour', price };
  // 남은 것은 pending. 중지를 요청했으면 Ready가 되기 전에 내려가 과금되지 않는다.
  if (desiredState === 'stopped') return { kind: 'free' };
  return { kind: 'perHourPending', price };
}

/** `sizeCellOf`의 입력. */
export type SizeCellInput = {
  size: string;
  /** 크기 목록(API 순서, 작은 것부터). 모르면(불러오는 중·실패) null. */
  sizes: ReadonlyMap<string, WorkspaceSizeOption> | null;
};

/** `sizeLevel`의 입력. */
export type SizeLevelInput = {
  size: string;
  /** 크기 이름(API 순서, 작은 것부터). */
  order: readonly string[];
};

/** 크기 단계(042 SPEC "크기 칸"): 목록 안 순서까지 채운다. 목록에 없는 크기면 null. 목록 표·요금 표가 함께 쓴다(049). */
export function sizeLevel({
  size,
  order,
}: SizeLevelInput): SizeLevelView | null {
  const index = order.indexOf(size);
  return index === -1 ? null : { filled: index + 1, total: order.length };
}

/** 크기 칸(042 SPEC "크기 칸"): 목록 안 순서까지 채운 막대와 사양. 목록을 모르거나 없는 크기면 이름만. */
export function sizeCellOf({ size, sizes }: SizeCellInput): SizeCellView {
  const option = sizes?.get(size);
  if (sizes === null || option === undefined) {
    return { name: size, level: null, spec: null };
  }
  return {
    name: size,
    level: sizeLevel({ size, order: [...sizes.keys()] }),
    spec: `${formatCpu(option.cpuMillicores)} · ${formatBytes(option.memoryBytes)}`,
  };
}

/** 이번 달 사용 칸(042 SPEC "이번 달 사용 칸" 표). 사용량을 모르면 null을 넘긴다. */
export function monthUsageCellOf(
  selection: MonthUsageSelection | null,
): MonthUsageCellView {
  if (selection === null) return { amount: '—', detail: null };
  switch (selection.kind) {
    case 'none':
      return { amount: formatAmount('0.00'), detail: formatDuration(0) };
    case 'one':
      return {
        amount: formatAmount(selection.amount),
        detail: formatDuration(selection.usageMs),
      };
    case 'ambiguous':
      return { amount: '—', detail: '사용량 화면에서 확인' };
  }
}

/** `usageSortValue`의 입력. */
export type UsageSortValueInput = {
  ws: Pick<Workspace, 'name' | 'createdAt'>;
  /** 이번 달 사용량의 workspace별 항목. 모르면 null. */
  usages: readonly UsageWorkspace[] | null;
};

/** "{M}월 사용" 정렬 값(042 SPEC "정렬"): 고른 항목이 1개면 그 금액(1/100원), 그 밖은 0. */
export function usageSortValue({ ws, usages }: UsageSortValueInput): bigint {
  if (usages === null) return 0n;
  const selection = selectMonthUsage({
    workspaces: usages,
    name: ws.name,
    createdAt: ws.createdAt,
  });
  return selection.kind === 'one' ? amountCents(selection.amount) : 0n;
}

/** URL `status`로 쓰는 필터 값(SPEC 표 순서). `all`은 쿼리에서 뺀다. */
export const STATUS_FILTER_VALUES: readonly WorkspaceStatusFilter[] = [
  'running',
  'pending',
  'stopped',
  'failed',
  'deleting',
];

/** URL `status` 값을 필터로 바꾼다. 없으면 `all`, 모르는 값이면 null(호출하는 쪽이 URL에서 지운다). */
export function parseStatusFilter(
  value: string | null,
): WorkspaceStatusFilter | null {
  if (value === null) return 'all';
  return STATUS_FILTER_VALUES.find((filter) => filter === value) ?? null;
}

/** 필터마다 들어가는 표시 상태(SPEC "검색·필터" 표). `all`은 모두(알 수 없음 포함). */
const FILTER_STATUSES: Readonly<
  Record<Exclude<WorkspaceStatusFilter, 'all'>, readonly DisplayStatus[]>
> = {
  running: ['running'],
  pending: ['pending', 'starting'],
  stopped: ['stopping', 'stopped'],
  failed: ['failed'],
  deleting: ['deleting'],
};

/** 검색어를 비교할 모양으로: 앞뒤 공백을 빼고 소문자로. 길이는 `QUERY_MAX_LENGTH`에서 자른다. */
export function normalizeQuery(query: string): string {
  return query.slice(0, QUERY_MAX_LENGTH).trim().toLowerCase();
}

/** 거르기 조건. `query`는 URL 값 그대로다(비교할 때 `normalizeQuery`). `size`가 null이면 모든 크기. */
export type WorkspaceFilter = {
  query: string;
  status: WorkspaceStatusFilter;
  size: string | null;
};

/** 거르기에 쓰는 항목 값. */
type FilterTarget = Pick<
  Workspace,
  'name' | 'status' | 'desiredState' | 'size'
>;

/** 항목 하나가 조건에 맞는지(검색·상태·크기를 모두 만족). 빈 검색은 모두 맞는다. */
export function matchesFilter(
  ws: FilterTarget,
  filter: WorkspaceFilter,
): boolean {
  const query = normalizeQuery(filter.query);
  if (query !== '' && !ws.name.toLowerCase().includes(query)) return false;
  if (filter.size !== null && ws.size !== filter.size) return false;
  if (filter.status === 'all') return true;
  return FILTER_STATUSES[filter.status].includes(toDisplayStatus(ws));
}

/** 조건에 맞는 항목만 서버 순서 그대로 돌려준다. */
export function filterWorkspaces<T extends FilterTarget>(
  items: readonly T[],
  filter: WorkspaceFilter,
): T[] {
  return items.filter((ws) => matchesFilter(ws, filter));
}

/** 조건이 기본값(빈 검색, 전체, 모든 크기)인지. 기본값이면 "N개 중 M개"·"조건 지우기"를 보이지 않는다. */
export function isDefaultFilter(filter: WorkspaceFilter): boolean {
  return (
    normalizeQuery(filter.query) === '' &&
    filter.status === 'all' &&
    filter.size === null
  );
}

/** URL `size`로 받는 크기 이름의 최대 길이. 이 길이 이상이면 크기 이름일 수 없어 바로 지운다(040 SPEC). */
export const SIZE_PARAM_MAX_LENGTH = 63;

/** URL 값을 읽은 결과. `shouldClear`면 호출하는 쪽이 그 쿼리만 URL에서 지운다. */
export type ParsedParam<T> = { value: T; shouldClear: boolean };

/** URL `size`를 읽는다. 없으면 모든 크기(null), 빈 값·64자 이상이면 모든 크기로 보고 지운다. */
export function parseSizeParam(
  value: string | null,
): ParsedParam<string | null> {
  if (value === null) return { value: null, shouldClear: false };
  if (value === '' || value.length > SIZE_PARAM_MAX_LENGTH) {
    return { value: null, shouldClear: true };
  }
  return { value, shouldClear: false };
}

/** `sizeFilterOptions`의 입력. */
export type SizeFilterOptionsInput = {
  /** 크기 목록 API의 크기 이름(API 순서). 받기 전·실패면 null. */
  apiSizes: readonly string[] | null;
  /** 목록 항목의 크기(중복 가능). */
  itemSizes: readonly string[];
  /** 지금 고른 크기(null = 모든 크기). */
  selected: string | null;
};

/**
 * 크기 필터 선택지("모든 크기" 뒤의 크기 이름, 040 SPEC "선택지 순서"): 크기 목록 API 순서, 그 뒤에 목록에만 있는
 * 크기를 이름순, 고른 값이 없으면 끝에.
 */
export function sizeFilterOptions({
  apiSizes,
  itemSizes,
  selected,
}: SizeFilterOptionsInput): string[] {
  const options = [...(apiSizes ?? [])];
  const known = new Set(options);
  const extra = [...new Set(itemSizes)]
    .filter((size) => !known.has(size))
    .sort(compareText);
  options.push(...extra);
  if (selected !== null && !options.includes(selected)) options.push(selected);
  return options;
}

/** 기본 정렬: 만든 시각 내림(최신순, 서버 순서). URL에서 뺀다. */
export const DEFAULT_SORT: WorkspaceSort = {
  column: 'created',
  direction: 'desc',
};

const SORT_COLUMNS: readonly WorkspaceSortColumn[] = [
  'name',
  'status',
  'usage',
  'created',
];

/** URL `sort` 값으로. 기본 정렬이면 null(쿼리에서 뺀다). */
export function sortParamOf(sort: WorkspaceSort): string | null {
  if (isDefaultSort(sort)) return null;
  return sort.direction === 'desc' ? `-${sort.column}` : sort.column;
}

function isDefaultSort(sort: WorkspaceSort): boolean {
  return (
    sort.column === DEFAULT_SORT.column &&
    sort.direction === DEFAULT_SORT.direction
  );
}

/** URL `sort`를 읽는다. 없으면 기본. 모르는 값·빈 값·기본값(`-created`)을 적은 경우는 기본으로 보고 지운다. */
export function parseSortParam(
  value: string | null,
): ParsedParam<WorkspaceSort> {
  if (value === null) return { value: DEFAULT_SORT, shouldClear: false };
  const desc = value.startsWith('-');
  const column = SORT_COLUMNS.find(
    (candidate) => candidate === (desc ? value.slice(1) : value),
  );
  if (column === undefined) return { value: DEFAULT_SORT, shouldClear: true };
  const sort: WorkspaceSort = { column, direction: desc ? 'desc' : 'asc' };
  return { value: sort, shouldClear: isDefaultSort(sort) };
}

/** 열을 처음 누를 때의 방향: 이번 달 사용은 내림(금액 큰 것부터, 042), 그 밖은 오름. 만든 시각은 기본이 내림이라 누르면 오름이 된다. */
const FIRST_DIRECTION: Readonly<
  Record<WorkspaceSortColumn, WorkspaceSort['direction']>
> = {
  name: 'asc',
  status: 'asc',
  usage: 'desc',
  created: 'desc',
};

/** 열 머리를 눌렀을 때의 다음 정렬(040 SPEC "누르기"): 같은 열이면 방향을 바꾸고, 다른 열이면 그 열의 처음 방향. */
export function nextSort(
  current: WorkspaceSort,
  column: WorkspaceSortColumn,
): WorkspaceSort {
  if (current.column === column) {
    return {
      column,
      direction: current.direction === 'asc' ? 'desc' : 'asc',
    };
  }
  return { column, direction: FIRST_DIRECTION[column] };
}

/** 상태 정렬 순위(040 SPEC "상태 순위"). 작을수록 먼저 봐야 할 상태다. */
export const STATUS_SORT_RANK: Readonly<Record<DisplayStatus, number>> = {
  failed: 1,
  pending: 2,
  starting: 2,
  running: 3,
  stopping: 4,
  stopped: 5,
  deleting: 6,
  unknown: 7,
};

/** 문자 코드 순 비교(이름은 소문자·숫자·`-`뿐이라 사전순과 같다). */
function compareText(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

/** 정렬에 쓰는 항목 값. */
type SortTarget = Pick<
  Workspace,
  'name' | 'status' | 'desiredState' | 'size' | 'createdAt'
>;

/** `sortWorkspaces`의 입력. */
export type SortWorkspacesInput<T extends SortTarget> = {
  items: readonly T[];
  sort: WorkspaceSort;
  /** 이번 달 사용량의 workspace별 항목(`usageSortValue`). 모르면 null. */
  usages: readonly UsageWorkspace[] | null;
};

/**
 * 정렬한 새 배열(040 SPEC "정렬"). 같은 값이면 방향과 상관없이 만든 시각 최신 → 이름 오름으로 잇는다
 * (폴링마다 같은 값끼리 순서가 바뀌지 않게).
 */
export function sortWorkspaces<T extends SortTarget>({
  items,
  sort,
  usages,
}: SortWorkspacesInput<T>): T[] {
  const keyed = items.map((ws) => ({
    ws,
    key: sortKeyOf({ ws, sort, usages }),
  }));
  const sign = sort.direction === 'asc' ? 1 : -1;
  keyed.sort((a, b) => {
    // 열마다 키 종류가 하나(이름 string, 상태·만든 시각 number, 사용 금액 bigint)라 `<`·`>`로 비교한다.
    // string은 문자 코드 순이라 `compareText`와 같다.
    const primary = a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
    if (primary !== 0) return primary * sign;
    const created = b.ws.createdAt.getTime() - a.ws.createdAt.getTime();
    if (created !== 0) return created;
    return compareText(a.ws.name, b.ws.name);
  });
  return keyed.map(({ ws }) => ws);
}

function sortKeyOf({
  ws,
  sort,
  usages,
}: {
  ws: SortTarget;
  sort: WorkspaceSort;
  usages: readonly UsageWorkspace[] | null;
}): string | number | bigint {
  switch (sort.column) {
    case 'name':
      return ws.name;
    case 'status':
      return STATUS_SORT_RANK[toDisplayStatus(ws)];
    case 'usage':
      return usageSortValue({ ws, usages });
    case 'created':
      return ws.createdAt.getTime();
  }
}

/**
 * 행의 동작 배치(SPEC "동작 배치"). 켜짐은 `availableActions`(020 "버튼") 그대로이고 어디에 둘지만 정한다.
 * - 원하는 상태가 `stopped`면 주 버튼은 시작, 메뉴는 삭제
 * - 그 밖(`running`, 알 수 없음)은 주 버튼이 열기, 메뉴는 보이는 것 가운데 중지·삭제
 */
export function rowActions(
  ws: Pick<Workspace, 'status' | 'desiredState' | 'url'>,
  busy: boolean,
): RowActions {
  const actions = availableActions(ws, busy);
  const primary =
    ws.desiredState === 'stopped'
      ? { action: 'start' as const, availability: actions.start }
      : { action: 'open' as const, availability: actions.open };
  const menu = (['stop', 'delete'] as const)
    .filter((action) => actions[action] !== 'hidden')
    .map((action) => ({ action, availability: actions[action] }));
  return { primary, menu };
}
