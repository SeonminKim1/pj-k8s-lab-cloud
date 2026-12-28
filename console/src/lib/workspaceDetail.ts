import type {
  Workspace,
  WorkspaceDetailView,
  WorkspaceSizeOption,
} from '../types/workspace';
import { formatKoreaDateTime } from './dateFormat';
import {
  logoOf,
  priceCellOf,
  rowActions,
  sizeLevel,
  specValueOf,
} from './workspaceTable';
import {
  failureShortLabel,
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
  const failureText = failureTextOf(ws);
  return {
    name: ws.name,
    type: ws.type,
    logo: logoOf(ws.type),
    size: ws.size,
    sizeLevel:
      sizes === null
        ? null
        : sizeLevel({ size: ws.size, order: [...sizes.keys()] }),
    status,
    failureText,
    failureShort: failureText === null ? null : failureShortLabel(ws.reason),
    idleStopped: isIdleStopped(ws),
    price: priceCellOf({ ws, prices }),
    spec:
      option === undefined
        ? null
        : {
            cpu: specValueOf(formatCpu(option.cpuMillicores)),
            memory: specValueOf(formatBytes(option.memoryBytes)),
            storage: specValueOf(formatBytes(option.storageBytes)),
          },
    createdAtText: formatKoreaDateTime(ws.createdAt),
    url: ws.url,
    actions: rowActions(ws, busy),
    canCopyUrl: ws.url !== null,
    canCopyToken: status !== 'deleting' && !busy && !copyingToken,
  };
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
