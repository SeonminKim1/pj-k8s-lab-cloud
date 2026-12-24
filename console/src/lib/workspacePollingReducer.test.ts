import { describe, expect, it } from 'vitest';
import { ErrorCode } from '../errors/AppError';
import type { Workspace } from '../types/workspace';
import {
  initialWorkspacePollingState,
  workspacePollingReducer,
  type WorkspacePollingAction,
  type WorkspacePollingState,
} from './workspacePollingReducer';

function item(name: string): Workspace {
  return {
    name,
    type: 'notebook',
    size: 'small',
    desiredState: 'running',
    status: 'running',
    reason: null,
    stopReason: null,
    url: null,
    createdAt: new Date('2026-12-17T09:30:00.000Z'),
  };
}

function run(
  actions: WorkspacePollingAction[],
  from: WorkspacePollingState = initialWorkspacePollingState,
): WorkspacePollingState {
  return actions.reduce(workspacePollingReducer, from);
}

const ready = run([{ type: 'loaded', items: [item('a')] }]);

describe('처음 불러오기', () => {
  it('처음 상태는 불러오는 중', () => {
    expect(initialWorkspacePollingState).toMatchObject({
      load: 'loading',
      items: [],
      loadError: null,
      refreshFailed: false,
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
    expect(run([{ type: 'refreshFailed' }])).toBe(initialWorkspacePollingState);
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
