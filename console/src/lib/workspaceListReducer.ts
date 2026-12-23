import {
  initialWorkspacePollingState,
  type WorkspacePollingState,
} from './workspacePollingReducer';

/**
 * 목록 화면이 가진 동작 상태. 목록 화면을 떠나면 사라진다(목록 자체는 레이아웃의 폴링 상태).
 * 동작 결과는 토스트(레이아웃)로 보이므로 여기에 두지 않는다.
 */
export type WorkspaceActionState = {
  /** 동작이 처리 중인 workspace 이름. */
  busy: readonly string[];
};

/** 목록 화면이 그리는 상태: 레이아웃의 폴링 상태와 이 화면의 동작 상태를 합친 값. */
export type WorkspaceListState = WorkspacePollingState & WorkspaceActionState;

/** 동작 상태를 바꾸는 동작. */
export type WorkspaceActionAction =
  | { type: 'actionStarted'; name: string }
  | { type: 'actionFinished'; name: string };

/** 처음 동작 상태(처리 중 없음). */
export const initialWorkspaceActionState: WorkspaceActionState = {
  busy: [],
};

/** 처음 목록 화면 상태(처음 불러오는 중, 동작 없음). */
export const initialWorkspaceListState: WorkspaceListState = {
  ...initialWorkspacePollingState,
  ...initialWorkspaceActionState,
};

/** 동작 상태 전이. 처리 중은 항목별로 시작·끝난다. 목록이 바뀌어도(폴링) 처리 중은 그대로다. */
export function workspaceListReducer(
  state: WorkspaceActionState,
  action: WorkspaceActionAction,
): WorkspaceActionState {
  switch (action.type) {
    case 'actionStarted':
      if (state.busy.includes(action.name)) return state;
      return { busy: [...state.busy, action.name] };
    case 'actionFinished':
      if (!state.busy.includes(action.name)) return state;
      return { busy: state.busy.filter((name) => name !== action.name) };
  }
}
