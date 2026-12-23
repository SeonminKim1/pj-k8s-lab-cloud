import type { ErrorDetail } from '../errors/AppError';
import type { Workspace } from '../types/workspace';

/** 레이아웃이 폴링하는 workspace 목록의 상태(`docs/020-ui-workspace-list/spec.md` "상태 갱신"). */
export type WorkspacePollingState = {
  /** 처음 불러오기의 진행. `ready`가 된 뒤에는 돌아가지 않는다. */
  load: 'loading' | 'failed' | 'ready';
  /** 마지막으로 받은 목록(서버 순서). */
  items: readonly Workspace[];
  /** 처음 불러오기 실패의 에러. */
  loadError: ErrorDetail | null;
  /** 처음 불러오기 뒤의 갱신이 실패했다(마지막 목록은 그대로 보인다). */
  refreshFailed: boolean;
};

/** 폴링 상태를 바꾸는 동작. */
export type WorkspacePollingAction =
  /** 목록 요청이 성공했다. */
  | { type: 'loaded'; items: readonly Workspace[] }
  /** 처음 불러오기가 실패했다. */
  | { type: 'loadFailed'; error: ErrorDetail }
  /** 처음 불러오기 뒤의 갱신이 실패했다. */
  | { type: 'refreshFailed' }
  /** 처음 불러오기 실패에서 다시 시도한다. */
  | { type: 'retry' };

/** 처음 상태(처음 불러오는 중). */
export const initialWorkspacePollingState: WorkspacePollingState = {
  load: 'loading',
  items: [],
  loadError: null,
  refreshFailed: false,
};

/**
 * 폴링 상태 전이.
 * - 성공하면 목록을 바꾸고 갱신 실패 안내를 지운다.
 * - 처음 불러오기가 끝난 뒤에는 처음 실패 화면으로 돌아가지 않고, 갱신 실패는 목록을 지우지 않는다.
 */
export function workspacePollingReducer(
  state: WorkspacePollingState,
  action: WorkspacePollingAction,
): WorkspacePollingState {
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
  }
}
