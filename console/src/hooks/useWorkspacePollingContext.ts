import { createContext, useContext } from 'react';
import type { WorkspacePollingHandle } from './useWorkspacePolling';

/**
 * 레이아웃의 workspace 목록 폴링(`useWorkspacePolling`의 결과). 레이아웃(`ConsoleLayoutPage`)이
 * 제공하고, 목록을 쓰는 화면은 목록 요청을 따로 보내지 않고 이것을 읽는다.
 */
export const WorkspacePollingContext =
  createContext<WorkspacePollingHandle | null>(null);

/** 레이아웃의 폴링을 읽는다. 제공자 밖에서 부르면 개발 실수라 예외를 던진다. */
export function useWorkspacePollingContext(): WorkspacePollingHandle {
  const polling = useContext(WorkspacePollingContext);
  if (polling === null) {
    throw new Error('WorkspacePollingContext 제공자 밖에서 불렀다');
  }
  return polling;
}
