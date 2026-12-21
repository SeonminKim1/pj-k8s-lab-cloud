import type { ErrorDetail } from '../errors/AppError';
import type { Workspace } from '../types/workspace';

/** 목록 화면 상태(SPEC "화면 상태"). */
export type WorkspaceListState = {
  /** 처음 불러오기의 진행. `ready`가 된 뒤에는 돌아가지 않는다. */
  load: 'loading' | 'failed' | 'ready';
  /** 마지막으로 받은 목록(서버 순서). */
  items: readonly Workspace[];
  /** 처음 불러오기 실패의 에러. */
  loadError: ErrorDetail | null;
  /** 처음 불러오기 뒤의 갱신이 실패했다(마지막 목록은 그대로 보인다). */
  refreshFailed: boolean;
  /** 동작 결과 알림 한 줄. */
  notice: ErrorDetail | null;
  /** 동작이 처리 중인 workspace 이름. */
  busy: readonly string[];
};

/** 목록 화면 상태를 바꾸는 동작. */
export type WorkspaceListAction =
  /** 목록 요청이 성공했다. */
  | { type: 'loaded'; items: readonly Workspace[] }
  /** 처음 불러오기가 실패했다. */
  | { type: 'loadFailed'; error: ErrorDetail }
  /** 처음 불러오기 뒤의 갱신이 실패했다. */
  | { type: 'refreshFailed' }
  /** 처음 불러오기 실패에서 다시 시도한다. */
  | { type: 'retry' }
  | { type: 'actionStarted'; name: string }
  | { type: 'actionFinished'; name: string }
  /** 동작 결과를 알린다(이전 알림을 바꾼다). */
  | { type: 'notify'; error: ErrorDetail }
  | { type: 'dismissNotice' };

/** 처음 상태(처음 불러오는 중). */
export const initialWorkspaceListState: WorkspaceListState = {
  load: 'loading',
  items: [],
  loadError: null,
  refreshFailed: false,
  notice: null,
  busy: [],
};

/**
 * 목록 화면 상태 전이.
 * - 성공하면 목록을 바꾸고 갱신 실패 안내를 지운다.
 * - 처음 불러오기가 끝난 뒤에는 처음 실패 화면으로 돌아가지 않고, 갱신 실패는 목록을 지우지 않는다.
 * - 알림은 새 알림·닫기·새 동작 시작으로만 바뀐다(목록 갱신은 지우지 않는다).
 */
export function workspaceListReducer(
  state: WorkspaceListState,
  action: WorkspaceListAction,
): WorkspaceListState {
  switch (action.type) {
    case 'loaded':
      return {
        ...state,
        load: 'ready',
        items: action.items,
        loadError: null,
        refreshFailed: false,
      };
    case 'loadFailed':
      if (state.load === 'ready') return { ...state, refreshFailed: true };
      return { ...state, load: 'failed', loadError: action.error };
    case 'refreshFailed':
      if (state.load !== 'ready') return state;
      return { ...state, refreshFailed: true };
    case 'retry':
      if (state.load !== 'failed') return state;
      return { ...state, load: 'loading', loadError: null };
    case 'actionStarted':
      if (state.busy.includes(action.name)) return state;
      // 새 동작을 시작하면 이전 동작의 알림은 지난 일이다.
      return { ...state, busy: [...state.busy, action.name], notice: null };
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
