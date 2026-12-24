import type { MonthUsageSelection, UsageWorkspace } from '../types/usage';
import type {
  Workspace,
  WorkspaceDetailView,
  WorkspaceSizeOption,
} from '../types/workspace';
import { formatLocalDateTime } from './dateFormat';
import { priceCellOf, rowActions } from './workspaceTable';
import {
  failureTextOf,
  isIdleStopped,
  toDisplayStatus,
} from './workspaceStatus';
import { formatBytes, formatCpu } from './workspaceSizeFormat';

/** `toDetailView`의 입력. */
export type DetailViewInput = {
  ws: Workspace;
  /** 크기별 시간당 단가(사이드바와 같은 값). 모르면 null. */
  prices: ReadonlyMap<string, number> | null;
  /** 크기 목록 전체. 모르면 null. */
  sizes: ReadonlyMap<string, WorkspaceSizeOption> | null;
  /** 그 항목에 처리 중인 동작이 있는지(020 버튼 조건). */
  busy: boolean;
  /** 토큰 복사 요청이 진행 중인지. */
  copyingToken: boolean;
};

/**
 * 상세 화면에 그릴 값(027 SPEC "표시 데이터"). 표시 상태·요금·동작은 목록과 같은 함수로 정한다.
 * 토큰 복사는 삭제 중이 아니고 처리 중·복사 중이 아닐 때만 켜진다.
 */
export function toDetailView({
  ws,
  prices,
  sizes,
  busy,
  copyingToken,
}: DetailViewInput): WorkspaceDetailView {
  const status = toDisplayStatus(ws);
  const option = sizes?.get(ws.size);
  return {
    name: ws.name,
    type: ws.type,
    size: ws.size,
    status,
    failureText: failureTextOf(ws),
    idleStopped: isIdleStopped(ws),
    price: priceCellOf({ ws, prices }),
    spec:
      option === undefined
        ? null
        : {
            cpu: formatCpu(option.cpuMillicores),
            memory: formatBytes(option.memoryBytes),
            storage: formatBytes(option.storageBytes),
          },
    createdAtText: formatLocalDateTime(ws.createdAt),
    url: ws.url,
    actions: rowActions(ws, busy),
    canCopyUrl: ws.url !== null,
    canCopyToken: status !== 'deleting' && !busy && !copyingToken,
  };
}

/** `selectMonthUsage`의 입력. */
export type SelectMonthUsageInput = {
  workspaces: readonly UsageWorkspace[];
  name: string;
  createdAt: Date;
};

/**
 * 이번 달 사용량의 workspace별 항목 중 지금 workspace의 것을 고른다(027 SPEC "항목 고르기").
 * 이름이 같고 `firstDate`가 만든 날(UTC) 이후인 항목. 지운 같은 이름의 항목은 `firstDate`가 만든 날 이전이라
 * 걸러진다. 둘 이상이면 같은 날 지우고 다시 만든 경우라 구분하지 않는다.
 */
export function selectMonthUsage({
  workspaces,
  name,
  createdAt,
}: SelectMonthUsageInput): MonthUsageSelection {
  // `YYYY-MM-DD` 문자열은 사전순이 날짜순이다.
  const createdDate = createdAt.toISOString().slice(0, 10);
  const matched = workspaces.filter(
    (item) => item.name === name && item.firstDate >= createdDate,
  );
  if (matched.length === 0) return { kind: 'none' };
  if (matched.length > 1) return { kind: 'ambiguous' };
  const [only] = matched;
  return { kind: 'one', usageMs: only.usageMs, amount: only.amount };
}

/** 상세 화면이 목록으로 옮길 때 싣는 `location.state`(027 PLAN "삭제 성공 토스트는 목록 화면이 띄운다"). */
export type DeletedWorkspaceState = { deletedWorkspace: string };

/** `location.state`에서 삭제한 workspace 이름을 꺼낸다. 모양이 다르면 null. */
export function deletedNameFromState(state: unknown): string | null {
  if (typeof state !== 'object' || state === null) return null;
  const value = (state as Record<string, unknown>).deletedWorkspace;
  return typeof value === 'string' && value !== '' ? value : null;
}

/**
 * 사이드바 "Workspace" 메뉴의 지금 화면 표시(`aria-current`). 목록(`/`)은 `page`, 상세(`/workspaces/...`)는
 * 그 메뉴 아래 화면이라 `true`, 그 밖은 null.
 */
export function workspaceMenuCurrent(pathname: string): 'page' | 'true' | null {
  if (pathname === '/') return 'page';
  return pathname.startsWith('/workspaces/') ? 'true' : null;
}

/** 상세 화면 경로. */
export function workspaceDetailPath(name: string): string {
  return `/workspaces/${encodeURIComponent(name)}`;
}
