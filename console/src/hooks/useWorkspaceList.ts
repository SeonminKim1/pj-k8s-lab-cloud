import { useCallback, useEffect, useReducer, useRef } from 'react';
import { isAbortError } from '../data/apiClient';
import { sessionRepository } from '../data/sessionRepository';
import { listWorkspaces } from '../data/workspaceRepository';
import { AppError, ErrorCode, toErrorDetail } from '../errors/AppError';
import {
  initialWorkspaceListState,
  workspaceListReducer,
  type WorkspaceListState,
} from '../lib/workspaceListReducer';
import { nextPollDelayMs } from '../lib/workspaceStatus';
import type { Workspace } from '../types/workspace';
import { useAuthFailure } from './useAuthFailure';
import { usePageVisible } from './usePageVisible';

/** 목록 화면 hook의 결과. */
export type WorkspaceListHandle = {
  state: WorkspaceListState;
  /** 처음 불러오기 실패에서 다시 부른다. */
  retry: () => void;
};

/**
 * workspace 목록을 불러오고 주기적으로 다시 부른다(SPEC "상태 갱신").
 * - 다음 요청은 응답이 온 뒤 예약한다. 새 요청은 진행 중인 요청을 취소해 늦은 응답을 버린다.
 * - 폴링은 처음 불러오기가 성공한 뒤에만, 탭이 보일 때만 한다. 다시 보이면 바로 부른다.
 * - 응답 콜백은 렌더 값(`state`)이 아니라 ref를 읽는다. 방금 보낸 dispatch가 아직 반영되지 않았다.
 */
export function useWorkspaceList(): WorkspaceListHandle {
  const handleAuthFailure = useAuthFailure();
  const [state, dispatch] = useReducer(
    workspaceListReducer,
    initialWorkspaceListState,
  );
  const visible = usePageVisible();

  // 경로가 바뀌면 handleAuthFailure가 새로 만들어진다. 안정된 refresh가 최신 값을 쓰게 ref에 둔다.
  const authFailureRef = useRef(handleAuthFailure);
  const visibleRef = useRef(visible);
  const mountedRef = useRef(false);
  const hasLoadedRef = useRef(false);
  const itemsRef = useRef<readonly Workspace[]>([]);
  const listControllerRef = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 예약된 타이머가 부를 refresh. useCallback 안에서 자기 자신을 참조하지 않게 ref로 둔다.
  const refreshRef = useRef<() => void>(() => {});

  // 아래 effect들보다 먼저 선언해 같은 커밋에서 먼저 갱신되게 한다.
  useEffect(() => {
    authFailureRef.current = handleAuthFailure;
  }, [handleAuthFailure]);

  const clearTimer = useCallback(() => {
    if (timerRef.current === null) return;
    clearTimeout(timerRef.current);
    timerRef.current = null;
  }, []);

  /**
   * 목록을 부른다. 진행 중인 요청과 예약을 지우고 새로 시작한다. 이벤트 핸들러(동작 성공 등)에서도
   * 부른다. `ready` 여부는 보지 않으므로 동작처럼 목록이 보인 뒤에만 생기는 곳에서 부른다.
   */
  const refresh = useCallback((): void => {
    if (!mountedRef.current) return;
    listControllerRef.current?.abort();
    listControllerRef.current = null;
    clearTimer();

    const session = sessionRepository.read(Date.now());
    if (session === null) {
      authFailureRef.current(new AppError(ErrorCode.AUTH_INVALID_TOKEN));
      return;
    }
    const controller = new AbortController();
    listControllerRef.current = controller;

    const scheduleNext = (items: readonly Workspace[]): void => {
      if (listControllerRef.current === controller) {
        listControllerRef.current = null;
      }
      if (!hasLoadedRef.current || !visibleRef.current) return;
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        refreshRef.current();
      }, nextPollDelayMs(items));
    };

    listWorkspaces(session.accessToken, controller.signal).then(
      (items) => {
        if (controller.signal.aborted) return;
        hasLoadedRef.current = true;
        itemsRef.current = items;
        dispatch({ type: 'loaded', items });
        scheduleNext(items);
      },
      (error: unknown) => {
        if (controller.signal.aborted || isAbortError(error)) return;
        if (authFailureRef.current(error)) return;
        if (hasLoadedRef.current) {
          dispatch({ type: 'refreshFailed' });
        } else {
          dispatch({ type: 'loadFailed', error: toErrorDetail(error) });
        }
        scheduleNext(itemsRef.current);
      },
    );
  }, [clearTimer]);

  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);

  // 처음 불러오기. StrictMode의 두 번째 마운트도 여기서 다시 시작한다(cleanup이 모두 정리했다).
  useEffect(() => {
    mountedRef.current = true;
    refresh();
    return () => {
      mountedRef.current = false;
      clearTimer();
      listControllerRef.current?.abort();
      listControllerRef.current = null;
    };
  }, [refresh, clearTimer]);

  // 숨으면 예약을 지운다(진행 중 요청은 두고, 끝나도 예약하지 않는다). 다시 보이면 바로 부른다.
  useEffect(() => {
    visibleRef.current = visible;
    if (!visible) {
      clearTimer();
      return;
    }
    // 이미 불러온 뒤 다시 마운트되면(Fast Refresh 등) 마운트 effect와 겹쳐 두 번 부르지만,
    // 첫 요청은 곧바로 취소되고 타이머도 하나만 남는다.
    if (hasLoadedRef.current) refresh();
  }, [visible, refresh, clearTimer]);

  const retry = useCallback(() => {
    // 처음 불러오기 실패 화면에서만 의미가 있다. 진행 중이면 겹쳐 보내지 않는다.
    if (hasLoadedRef.current || listControllerRef.current !== null) return;
    dispatch({ type: 'retry' });
    refresh();
  }, [refresh]);

  return { state, retry };
}
