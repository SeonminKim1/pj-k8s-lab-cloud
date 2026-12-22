import type { ErrorDetail } from '../errors/AppError';
import type { UsageMonth, UsageReport } from '../types/usage';

/**
 * 요청 하나를 가리키는 키: 요청한 `month`(없으면 빈 값)와 다시 부르기 횟수.
 * 상태의 키가 지금 키와 다르면 그 상태는 옛 요청의 것이다.
 */
export type UsageRequestKey = string;

/** 사용량 화면 상태(SPEC "화면 상태"). */
export type UsageState =
  | { status: 'loading'; key: UsageRequestKey; month: UsageMonth | null }
  | {
      status: 'error';
      key: UsageRequestKey;
      month: UsageMonth | null;
      error: ErrorDetail;
    }
  | { status: 'ready'; key: UsageRequestKey; report: UsageReport };

/** 사용량 화면 상태를 바꾸는 동작. */
export type UsageAction =
  /** 요청을 시작했다. `month`는 보일 달(모르면 null). */
  | { type: 'started'; key: UsageRequestKey; month: UsageMonth | null }
  | { type: 'loaded'; key: UsageRequestKey; report: UsageReport }
  | { type: 'failed'; key: UsageRequestKey; error: ErrorDetail };

/** 요청 키를 만든다. `month`는 요청에 실을 `YYYY-MM`(없으면 null). */
export function usageRequestKey(
  month: string | null,
  attempt: number,
): UsageRequestKey {
  return `${month ?? ''}#${attempt}`;
}

/** 처음 상태: 어떤 요청에도 속하지 않는 불러오는 중. */
export const initialUsageState: UsageState = {
  status: 'loading',
  key: '',
  month: null,
};

/**
 * 사용량 화면 상태 전이.
 * - 시작하면 이전 값을 지우고 불러오는 중으로 간다.
 * - 결과는 지금 요청의 키와 같을 때만 받는다(취소한 옛 요청의 결과는 버린다).
 */
export function usageReducer(
  state: UsageState,
  action: UsageAction,
): UsageState {
  switch (action.type) {
    case 'started':
      return { status: 'loading', key: action.key, month: action.month };
    case 'loaded':
      if (action.key !== state.key) return state;
      return { status: 'ready', key: action.key, report: action.report };
    case 'failed':
      if (action.key !== state.key) return state;
      return {
        status: 'error',
        key: action.key,
        month: visibleMonthOf(state),
        error: action.error,
      };
  }
}

/** 화면에 그릴 상태를 고르는 입력. */
export type SelectUsageViewInput = {
  state: UsageState;
  /** 지금 URL과 다시 부르기 횟수로 만든 키. */
  key: UsageRequestKey;
  /** 상태가 옛 요청의 것일 때 제목에 쓸 보일 달(모르면 null). */
  month: UsageMonth | null;
};

/**
 * 화면에 그릴 상태. 상태의 키가 지금 키와 다르면 불러오는 중으로 본다.
 * URL이 바뀐 첫 렌더는 effect가 `started`를 보내기 전이라, 이렇게 보지 않으면 옛 달의 값이
 * 새 달 제목 아래 한 번 그려진다.
 */
export function selectUsageView({
  state,
  key,
  month,
}: SelectUsageViewInput): UsageState {
  if (state.key === key) return state;
  return { status: 'loading', key, month };
}

/** 보일 달을 정하는 입력. */
export type PendingMonthInput = {
  state: UsageState;
  /** URL의 달(없거나 틀렸으면 null). */
  month: UsageMonth | null;
};

/**
 * 요청을 시작할 때 제목에 둘 달. URL의 달이 있으면 그 달이다. 없으면(서버의 이번 달) 직전 상태가
 * 같은 `month` 없는 요청의 것일 때만 그 달을 쓴다(새로 고침 중 제목이 "사용량"으로 깜박이지 않게).
 */
export function pendingMonth({
  state,
  month,
}: PendingMonthInput): UsageMonth | null {
  if (month !== null) return month;
  return state.key.startsWith('#') ? visibleMonthOf(state) : null;
}

/** 보이는 달: 응답이 있으면 응답의 달, 아니면 상태가 아는 달. */
export function visibleMonthOf(state: UsageState): UsageMonth | null {
  return state.status === 'ready' ? state.report.month : state.month;
}
