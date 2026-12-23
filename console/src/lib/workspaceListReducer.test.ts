import { describe, expect, it } from 'vitest';
import {
  initialWorkspaceActionState,
  initialWorkspaceListState,
  workspaceListReducer,
  type WorkspaceActionAction,
  type WorkspaceActionState,
} from './workspaceListReducer';
import { initialWorkspacePollingState } from './workspacePollingReducer';

function run(
  actions: WorkspaceActionAction[],
  from: WorkspaceActionState = initialWorkspaceActionState,
): WorkspaceActionState {
  return actions.reduce(workspaceListReducer, from);
}

const ready = initialWorkspaceActionState;

describe('처음 상태', () => {
  it('처리 중이 없고, 화면 상태는 폴링의 처음 상태와 합친 값이다', () => {
    expect(initialWorkspaceActionState).toEqual({ busy: [] });
    expect(initialWorkspaceListState).toEqual({
      ...initialWorkspacePollingState,
      busy: [],
    });
  });
});

describe('처리 중', () => {
  it('항목별로 시작·끝', () => {
    const started = run(
      [
        { type: 'actionStarted', name: 'a' },
        { type: 'actionStarted', name: 'b' },
      ],
      ready,
    );
    expect(started.busy).toEqual(['a', 'b']);

    const finished = run([{ type: 'actionFinished', name: 'a' }], started);
    expect(finished.busy).toEqual(['b']);
  });

  it('같은 이름을 두 번 넣지 않는다', () => {
    const once = run([{ type: 'actionStarted', name: 'a' }], ready);
    expect(run([{ type: 'actionStarted', name: 'a' }], once)).toBe(once);
  });

  it('처리 중이 아닌 이름의 끝은 무시한다', () => {
    expect(run([{ type: 'actionFinished', name: 'a' }], ready)).toBe(ready);
  });
});
