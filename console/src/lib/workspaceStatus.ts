import type {
  ActionAvailability,
  DisplayStatus,
  Workspace,
  WorkspaceAction,
} from '../types/workspace';

/** 바뀌는 중인 항목이 있을 때의 폴링 주기(SPEC "상태 갱신"). */
export const FAST_POLL_MS = 5_000;
/** 그 밖의 폴링 주기. */
export const SLOW_POLL_MS = 30_000;

/**
 * 화면에 보일 상태(SPEC "표시 상태" 표를 위에서부터). 모르는 `status`·`desired_state`가 하나라도
 * 있으면 `unknown`(모든 버튼을 끈다).
 */
export function toDisplayStatus(
  ws: Pick<Workspace, 'status' | 'desiredState'>,
): DisplayStatus {
  const { status, desiredState } = ws;
  if (status === 'unknown' || desiredState === 'unknown') return 'unknown';
  if (status === 'deleting') return 'deleting';
  if (status === 'failed') return 'failed';
  if (desiredState === 'stopped' && status !== 'stopped') return 'stopping';
  if (desiredState === 'running' && status === 'stopped') return 'starting';
  // 남은 조합: desired running + pending/running, desired stopped + stopped
  return status;
}

/** 표시 상태가 곧 바뀔 상태인지(SPEC 표의 "바뀌는 중"). 빠른 폴링의 기준이다. */
export function isTransitioning(status: DisplayStatus): boolean {
  return (
    status === 'deleting' ||
    status === 'stopping' ||
    status === 'starting' ||
    status === 'pending'
  );
}

/**
 * 항목의 버튼 상태(SPEC "버튼" 표). `busy`(그 항목의 동작이 처리 중)이거나 표시 상태가
 * `unknown`이면 보이는 버튼을 모두 끈다.
 */
export function availableActions(
  ws: Pick<Workspace, 'status' | 'desiredState' | 'url'>,
  busy: boolean,
): Record<WorkspaceAction, ActionAvailability> {
  const display = toDisplayStatus(ws);
  const locked = busy || display === 'unknown';
  const notDeleting = display !== 'deleting';
  const visible = (shown: boolean, enabled: boolean): ActionAvailability => {
    if (!shown) return 'hidden';
    return enabled && !locked ? 'enabled' : 'disabled';
  };
  return {
    // 중지 중에는 아직 running일 수 있어도 표시 상태가 running이 아니라 꺼진다.
    open: visible(true, display === 'running' && ws.url !== null),
    stop: visible(ws.desiredState === 'running', notDeleting),
    start: visible(ws.desiredState === 'stopped', notDeleting),
    delete: visible(true, notDeleting),
  };
}

const FAILURE_MESSAGES: Readonly<Record<string, string>> = {
  quota_exceeded:
    '동시 실행 한도를 넘었어요. 다른 workspace를 중지하면 자동으로 다시 시도해요.',
  image_pull_failed:
    '실행 이미지를 받지 못했어요. 잠시 후 자동으로 다시 시도해요.',
  crash_loop: '노트북이 계속 종료되고 있어요. 중지했다가 다시 시작해 보세요.',
  unschedulable: '지금은 실행할 자리가 없어요. 자리가 나면 자동으로 시작해요.',
  invalid_manifest: '실행 설정이 거절됐어요. 관리자에게 문의해 주세요.',
  tenant_not_found: '계정 정보를 찾지 못했어요. 관리자에게 문의해 주세요.',
};

const UNKNOWN_FAILURE_MESSAGE = '알 수 없는 이유로 실패했어요.';

/**
 * 실패 사유 문구(SPEC "실패 사유 문구"). 모르는 코드와 null은 공통 문구.
 * 사유 코드를 더할 곳: 여기와 `docs/011-component-operator-workspace/spec.md`.
 */
export function failureMessage(reason: string | null): string {
  if (reason === null || !Object.hasOwn(FAILURE_MESSAGES, reason)) {
    return UNKNOWN_FAILURE_MESSAGE;
  }
  return FAILURE_MESSAGES[reason];
}

/** 카드에 보일 실패 사유. 표시 상태가 실패일 때만 문구, 아니면 null(SPEC "표시 데이터"). */
export function failureTextOf(
  ws: Pick<Workspace, 'status' | 'desiredState' | 'reason'>,
): string | null {
  return toDisplayStatus(ws) === 'failed' ? failureMessage(ws.reason) : null;
}

/**
 * 유휴 자동 중지 안내를 보일지(036 SPEC "표시 조건"). 멈춘 이유가 `idle`이고 표시 상태가
 * 중지됨·중지 중일 때만. 실패·삭제 중·알 수 없음은 그 상태의 안내가 먼저다.
 */
export function isIdleStopped(
  ws: Pick<Workspace, 'status' | 'desiredState' | 'stopReason'>,
): boolean {
  if (ws.stopReason !== 'idle') return false;
  const display = toDisplayStatus(ws);
  return display === 'stopped' || display === 'stopping';
}

/** 다음 목록 요청까지의 시간. 바뀌는 중인 항목이 하나라도 있으면 5초, 아니면 30초. */
export function nextPollDelayMs(
  items: readonly Pick<Workspace, 'status' | 'desiredState'>[],
): number {
  return items.some((ws) => isTransitioning(toDisplayStatus(ws)))
    ? FAST_POLL_MS
    : SLOW_POLL_MS;
}
