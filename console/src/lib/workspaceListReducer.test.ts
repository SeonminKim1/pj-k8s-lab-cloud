import { describe, expect, it } from 'vitest';
import { ErrorCode } from '../errors/AppError';
import type { Workspace } from '../types/workspace';
import {
  initialWorkspaceListState,
  workspaceListReducer,
  type WorkspaceListAction,
  type WorkspaceListState,
} from './workspaceListReducer';

function item(name: string): Workspace {
  return {
    name,
    type: 'notebook',
    size: 'small',
    desiredState: 'running',
    status: 'running',
    reason: null,
    url: null,
    createdAt: new Date('2026-12-17T09:30:00.000Z'),
  };
}

function run(
  actions: WorkspaceListAction[],
  from: WorkspaceListState = initialWorkspaceListState,
): WorkspaceListState {
  return actions.reduce(workspaceListReducer, from);
}

const ready = run([{ type: 'loaded', items: [item('a')] }]);

describe('처음 불러오기', () => {
  it('처음 상태는 불러오는 중', () => {
    expect(initialWorkspaceListState).toMatchObject({
      load: 'loading',
      items: [],
      refreshFailed: false,
      notice: null,
      busy: [],
    });
  });

  it('처음 실패 → 다시 시도 → 성공', () => {
    const failed = run([
      { type: 'loadFailed', error: ErrorCode.NETWORK_ERROR },
    ]);
    expect(failed).toMatchObject({
      load: 'failed',
      loadError: ErrorCode.NETWORK_ERROR,
    });

    const retrying = run([{ type: 'retry' }], failed);
    expect(retrying).toMatchObject({ load: 'loading', loadError: null });

    const loaded = run([{ type: 'loaded', items: [item('a')] }], retrying);
    expect(loaded).toMatchObject({ load: 'ready', items: [item('a')] });
  });

  it('빈 목록도 ready', () => {
    expect(run([{ type: 'loaded', items: [] }])).toMatchObject({
      load: 'ready',
      items: [],
    });
  });

  it('처음 불러오기 전의 refreshFailed는 무시한다', () => {
    expect(run([{ type: 'refreshFailed' }])).toBe(initialWorkspaceListState);
  });

  it('실패가 아닐 때 retry는 무시한다', () => {
    expect(run([{ type: 'retry' }], ready)).toBe(ready);
  });
});

describe('갱신', () => {
  it('성공 뒤 갱신 실패는 목록을 유지하고 안내만 켠다', () => {
    const state = run([{ type: 'refreshFailed' }], ready);
    expect(state).toMatchObject({
      load: 'ready',
      items: [item('a')],
      refreshFailed: true,
    });
  });

  it('성공 뒤의 loadFailed도 처음 실패 화면으로 돌아가지 않는다', () => {
    const state = run(
      [{ type: 'loadFailed', error: ErrorCode.UNKNOWN_ERROR }],
      ready,
    );
    expect(state).toMatchObject({
      load: 'ready',
      items: [item('a')],
      loadError: null,
      refreshFailed: true,
    });
  });

  it('다음 성공이 안내를 지우고 목록을 바꾼다', () => {
    const state = run(
      [{ type: 'refreshFailed' }, { type: 'loaded', items: [] }],
      ready,
    );
    expect(state).toMatchObject({ refreshFailed: false, items: [] });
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

  it('목록이 바뀌어도 처리 중은 유지된다', () => {
    const state = run(
      [
        { type: 'actionStarted', name: 'a' },
        { type: 'loaded', items: [] },
      ],
      ready,
    );
    expect(state.busy).toEqual(['a']);
  });
});

describe('알림', () => {
  it('새 알림이 이전 알림을 바꾸고, 닫으면 사라진다', () => {
    const first = run(
      [{ type: 'notify', error: ErrorCode.POPUP_BLOCKED }],
      ready,
    );
    expect(first.notice).toBe(ErrorCode.POPUP_BLOCKED);

    const second = run(
      [{ type: 'notify', error: ErrorCode.WORKSPACE_NOT_FOUND }],
      first,
    );
    expect(second.notice).toBe(ErrorCode.WORKSPACE_NOT_FOUND);

    expect(run([{ type: 'dismissNotice' }], second).notice).toBeNull();
  });

  it('새 동작을 시작하면 알림을 지운다', () => {
    const state = run(
      [
        { type: 'notify', error: ErrorCode.POPUP_BLOCKED },
        { type: 'actionStarted', name: 'a' },
      ],
      ready,
    );
    expect(state.notice).toBeNull();
  });

  it('목록 갱신은 알림을 지우지 않는다', () => {
    const state = run(
      [
        { type: 'notify', error: ErrorCode.POPUP_BLOCKED },
        { type: 'loaded', items: [] },
      ],
      ready,
    );
    expect(state.notice).toBe(ErrorCode.POPUP_BLOCKED);
  });
});
