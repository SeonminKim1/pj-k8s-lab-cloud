import type { ErrorDetail } from '../errors/AppError';
import {
  initialWorkspacePollingState,
  type WorkspacePollingState,
} from './workspacePollingReducer';

/** 목록 화면이 가진 동작 상태. 목록 화면을 떠나면 사라진다(목록 자체는 레이아웃의 폴링 상태). */
export type WorkspaceActionState = {
  /** 동작 결과 알림 한 줄. */
  notice: ErrorDetail | null;
  /** 동작이 처리 중인 workspace 이름. */
  busy: readonly string[];
};

/** 목록 화면이 그리는 상태: 레이아웃의 폴링 상태와 이 화면의 동작 상태를 합친 값. */
export type WorkspaceListState = WorkspacePollingState & WorkspaceActionState;

/** 동작 상태를 바꾸는 동작. */
export type WorkspaceActionAction =
  | { type: 'actionStarted'; name: string }
  | { type: 'actionFinished'; name: string }
  /** 동작 결과를 알린다(이전 알림을 바꾼다). */
  | { type: 'notify'; error: ErrorDetail }
  | { type: 'dismissNotice' };

/** 처음 동작 상태(알림 없음, 처리 중 없음). */
export const initialWorkspaceActionState: WorkspaceActionState = {
  notice: null,
  busy: [],
};

/** 처음 목록 화면 상태(처음 불러오는 중, 동작 없음). */
export const initialWorkspaceListState: WorkspaceListState = {
  ...initialWorkspacePollingState,
  ...initialWorkspaceActionState,
};

/**
 * 동작 상태 전이.
 * - 처리 중은 항목별로 시작·끝난다. 목록이 바뀌어도(폴링) 처리 중은 그대로다.
 * - 알림은 새 알림·닫기·새 동작 시작으로만 바뀐다(목록 갱신은 지우지 않는다).
 */
export function workspaceListReducer(
  state: WorkspaceActionState,
  action: WorkspaceActionAction,
): WorkspaceActionState {
  switch (action.type) {
    case 'actionStarted':
      if (state.busy.includes(action.name)) return state;
      // 새 동작을 시작하면 이전 동작의 알림은 지난 일이다.
      return { busy: [...state.busy, action.name], notice: null };
    case 'actionFinished':
      if (!state.busy.includes(action.name)) return state;
      return {
        ...state,
        busy: state.busy.filter((name) => name !== action.name),
      };
    case 'notify':
      return { ...state, notice: action.error };
    case 'dismissNotice':
      return { ...state, notice: null };
  }
}
