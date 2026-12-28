import { ErrorCode, type ErrorDetail } from '../errors/AppError';
import type { ToastTone } from '../types/toast';

/** 토스트를 띄우는 workspace 동작. */
export type WorkspaceToastAction =
  'create' | 'stop' | 'start' | 'delete' | 'open' | 'copyUrl' | 'copyToken';

/** 다시 시도할 수 있는 동작(SPEC "토스트": 중지·시작·삭제). */
export type RetryableAction = 'stop' | 'start' | 'delete';

/** 토스트의 다음 동작 종류. 함수는 hook이 붙인다(lib는 무엇을 붙일지만 정한다). */
export type WorkspaceToastNext = 'retry' | 'usage' | null;

/** 동작 토스트의 내용. */
export type WorkspaceToastContent = {
  key: string;
  tone: ToastTone;
  /** 제목 줄(마침표 없음, 050 SPEC 표). */
  title: string;
  /** 설명 줄. 없으면 null. */
  detail: string | null;
  next: WorkspaceToastNext;
};

const ACTION_LABELS: Readonly<Record<WorkspaceToastAction, string>> = {
  create: '만들기',
  stop: '중지',
  start: '시작',
  delete: '삭제',
  open: '열기',
  copyUrl: '접속 URL 복사',
  copyToken: '토큰 복사',
};

/** 동작의 화면 이름("중지" 등). 다음 동작 버튼 이름("lab1 중지 다시 시도")에도 쓴다. */
export function actionLabel(action: WorkspaceToastAction): string {
  return ACTION_LABELS[action];
}

/** 같은 workspace의 같은 동작 토스트는 하나만 남긴다(SPEC "쌓임"). */
export function toastKey(name: string, action: WorkspaceToastAction): string {
  return `${name}:${action}`;
}

/** 다시 시도할 수 있는 동작인지. */
export function isRetryable(
  action: WorkspaceToastAction,
): action is RetryableAction {
  return action === 'stop' || action === 'start' || action === 'delete';
}

/**
 * 성공 토스트(SPEC "토스트" 첫 표). 결과를 미리 말하지 않고 "요청했어요"까지만 말한다.
 * 열기는 새 탭이 열린 것이 결과라 null(띄우지 않는다). 복사도 null이다(버튼 글자로 알린다, 053).
 */
export function successToast(
  name: string,
  action: WorkspaceToastAction,
): WorkspaceToastContent | null {
  const key = toastKey(name, action);
  switch (action) {
    case 'create':
      return {
        key,
        tone: 'info',
        title: `${name}을(를) 만들고 있어요`,
        detail: '준비되면 열 수 있어요.',
        next: null,
      };
    case 'stop':
      return {
        key,
        tone: 'info',
        title: `${name} 중지를 요청했어요`,
        detail: '파일은 그대로 남고, 중지되면 과금도 멈춰요.',
        next: 'usage',
      };
    case 'start':
      return {
        key,
        tone: 'info',
        title: `${name} 시작을 요청했어요`,
        detail: '준비되면 과금이 시작돼요.',
        next: null,
      };
    case 'delete':
      return {
        key,
        tone: 'info',
        title: `${name} 삭제를 요청했어요`,
        detail: '정리가 끝나면 목록에서 사라져요.',
        next: null,
      };
    case 'open':
      return null;
    case 'copyUrl':
    case 'copyToken':
      // 복사 성공은 토스트 없이 버튼 글자와 읽기 문장으로 알린다(053 SPEC "접속 카드", `copyAnnouncement`).
      return null;
  }
}

/** 다시 시도할 만한 에러인지: 네트워크·500처럼 같은 요청이 다음에는 될 수 있는 것. */
function isTransient(error: ErrorDetail): boolean {
  return (
    error.code === ErrorCode.NETWORK_ERROR.code ||
    error.code === ErrorCode.UNKNOWN_ERROR.code
  );
}

/**
 * 실패 토스트(SPEC "토스트" 둘째 표). 쌓이므로 이름과 동작을 앞에 붙인다. 중지·시작·삭제의 네트워크·500
 * 실패에만 다시 시도를 붙인다.
 */
export function failureToast({
  name,
  action,
  error,
}: {
  name: string;
  action: WorkspaceToastAction;
  error: ErrorDetail;
}): WorkspaceToastContent {
  return {
    key: toastKey(name, action),
    tone: 'error',
    title: `${name} ${actionLabel(action)}에 실패했어요`,
    detail: error.message,
    next: isRetryable(action) && isTransient(error) ? 'retry' : null,
  };
}

/**
 * 다시 시도 시점에 그 동작이 꺼져 있거나 항목이 없을 때의 안내(SPEC "다시 시도"). 요청을 보내지 않았으므로 성공처럼
 * 보이지 않게 `error`(실패 아이콘, 닫을 때까지 남음)로 둔다(050 코드 리뷰).
 */
export function retrySkippedToast(
  name: string,
  action: RetryableAction,
): WorkspaceToastContent {
  return {
    key: toastKey(name, action),
    tone: 'error',
    title: `${name}의 상태가 바뀌어 다시 시도하지 않았어요`,
    detail: '지금 상태를 확인해 주세요.',
    next: null,
  };
}

/**
 * 복사 성공을 화면 읽기에 알리는 문장(053 SPEC "접속 카드"). 예전 성공 토스트의 제목과 같다.
 * 토큰 원문은 싣지 않는다(027 SPEC "토큰은 지역 변수로만").
 */
export function copyAnnouncement(
  name: string,
  action: 'copyUrl' | 'copyToken',
): string {
  return action === 'copyUrl'
    ? `${name} 접속 URL을 복사했어요`
    : `${name} 토큰을 복사했어요`;
}
