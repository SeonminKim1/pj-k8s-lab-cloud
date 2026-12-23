import type {
  DisplayStatus,
  PriceCell,
  RowActions,
  Workspace,
  WorkspaceStatusFilter,
} from '../types/workspace';
import { availableActions, toDisplayStatus } from './workspaceStatus';

/** 검색어 최대 길이(SPEC "검색·필터"). URL에서 읽을 때 자르고 검색칸의 `maxLength`도 같다. */
export const QUERY_MAX_LENGTH = 200;

/** `priceCellOf`의 입력. */
export type PriceCellInput = {
  ws: Pick<Workspace, 'status' | 'desiredState' | 'size'>;
  /** 크기별 시간당 단가. 크기 목록을 아직 받지 못했거나 실패했으면 null. */
  prices: ReadonlyMap<string, number> | null;
};

/**
 * 요금 칸(SPEC "요금 칸" 1~7행, 위에서부터 처음 맞는 줄). 과금 여부는 표시 상태가 아니라 서버 `status`로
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

/** 거르기 조건. `query`는 URL 값 그대로다(비교할 때 `normalizeQuery`). */
export type WorkspaceFilter = {
  query: string;
  status: WorkspaceStatusFilter;
};

/** 항목 하나가 조건에 맞는지(검색과 필터를 모두 만족). 빈 검색은 모두 맞는다. */
export function matchesFilter(
  ws: Pick<Workspace, 'name' | 'status' | 'desiredState'>,
  filter: WorkspaceFilter,
): boolean {
  const query = normalizeQuery(filter.query);
  if (query !== '' && !ws.name.toLowerCase().includes(query)) return false;
  if (filter.status === 'all') return true;
  return FILTER_STATUSES[filter.status].includes(toDisplayStatus(ws));
}

/** 조건에 맞는 항목만 서버 순서 그대로 돌려준다. */
export function filterWorkspaces<
  T extends Pick<Workspace, 'name' | 'status' | 'desiredState'>,
>(items: readonly T[], filter: WorkspaceFilter): T[] {
  return items.filter((ws) => matchesFilter(ws, filter));
}

/** 조건이 기본값(빈 검색, 전체)인지. 기본값이면 "N개 중 M개"를 보이지 않는다. */
export function isDefaultFilter(filter: WorkspaceFilter): boolean {
  return normalizeQuery(filter.query) === '' && filter.status === 'all';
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
