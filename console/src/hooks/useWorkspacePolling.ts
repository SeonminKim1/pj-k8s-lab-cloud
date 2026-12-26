import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { isAbortError } from '../data/apiClient';
import { sessionRepository } from '../data/sessionRepository';
import { listWorkspaces } from '../data/workspaceRepository';
import { AppError, ErrorCode, toErrorDetail } from '../errors/AppError';
import {
  initialWorkspacePollingState,
  workspacePollingReducer,
  type WorkspacePollingState,
} from '../lib/workspacePollingReducer';
import { nextPollDelayMs } from '../lib/workspaceStatus';
import type { Workspace } from '../types/workspace';
import { useAuthFailure } from './useAuthFailure';
import { usePageVisible } from './usePageVisible';

/** 예약된 다음 목록 요청(049 SPEC "다음 새로 고침 막대"). `at`은 예약한 시각(ms), `delayMs`는 간격. */
export type NextRefresh = {
  at: number;
  delayMs: number;
};

/** 레이아웃이 폴링하는 workspace 목록. 사이드바와 화면이 Context로 함께 쓴다. */
export type WorkspacePollingHandle = {
  state: WorkspacePollingState;
  /** 예약된 다음 요청. 요청 중이거나 예약이 없으면(탭 숨김, 처음 불러오기 전·실패) null. */
  nextRefresh: NextRefresh | null;
  /** 처음 불러오기 실패에서 다시 부른다. 진행 중이거나 이미 불러왔으면 무시한다. */
  retry: () => void;
  /**
   * 목록을 바로 다시 부른다(만들기 뒤, 결과를 모를 때). 처음 불러오기가 끝나기 전이면 무시한다.
   * 진행 중인 목록 요청은 취소된다.
   */
  reload: () => void;
  /**
   * `reload`와 같지만, 돌려준 promise가 이 요청의 결과를 반영한 뒤(취소면 그때) 끝난다. 동작은
   * 이것을 기다려 새 목록이 그려질 때 처리 중을 함께 푼다(옛 상태로 버튼이 다시 켜지지 않게).
   * 처음 불러오기가 성공하기 전에는 요청하지 않고 바로 끝난다. 안정된 함수다.
   */
  refreshNow: () => Promise<void>;
};

/**
 * workspace 목록을 불러오고 주기적으로 다시 부른다(`docs/020-ui-workspace-list/spec.md` "상태 갱신").
 * - 다음 요청은 응답이 온 뒤 예약한다. 새 요청은 진행 중인 요청을 취소해 늦은 응답을 버린다.
 * - 폴링은 처음 불러오기가 성공한 뒤에만, 탭이 보일 때만 한다. 다시 보이면 바로 부른다.
 * - 응답 콜백은 렌더 값(`state`)이 아니라 ref를 읽는다. 방금 보낸 dispatch가 아직 반영되지 않았다.
 * - 레이아웃이 부른다. 화면을 옮겨도 이어지고, 레이아웃이 사라질 때(로그아웃, 401) 정리한다.
 */
export function useWorkspacePolling(): WorkspacePollingHandle {
  const handleAuthFailure = useAuthFailure();
  const [state, dispatch] = useReducer(
    workspacePollingReducer,
    initialWorkspacePollingState,
  );
  const visible = usePageVisible();
  const [nextRefresh, setNextRefresh] = useState<NextRefresh | null>(null);

  // 경로가 바뀌면 handleAuthFailure가 새로 만들어진다. 안정된 refresh가 최신 값을 쓰게 ref에 둔다.
  const authFailureRef = useRef(handleAuthFailure);
  const visibleRef = useRef(visible);
  const mountedRef = useRef(false);
  const hasLoadedRef = useRef(false);
  const itemsRef = useRef<readonly Workspace[]>([]);
  const listControllerRef = useRef<AbortController | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 예약된 타이머가 부를 refresh. useCallback 안에서 자기 자신을 참조하지 않게 ref로 둔다.
  const refreshRef = useRef<() => Promise<void>>(() => Promise.resolve());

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
   * 목록을 부른다. 진행 중인 요청과 예약을 지우고 새로 시작한다. 처음 불러오기 여부를 보지 않으므로
   * 밖에는 `refreshNow`(처음 불러오기 뒤에만)로 내놓는다.
   */
  const refresh = useCallback((): Promise<void> => {
    if (!mountedRef.current) return Promise.resolve();
    listControllerRef.current?.abort();
    listControllerRef.current = null;
    clearTimer();
    // 요청 중에는 예약이 없다(049 SPEC "다음 새로 고침 막대"). 이미 null이면 다시 그리지 않는다.
    setNextRefresh(null);

    const session = sessionRepository.read(Date.now());
    if (session === null) {
      authFailureRef.current(new AppError(ErrorCode.AUTH_INVALID_TOKEN));
      return Promise.resolve();
    }
    const controller = new AbortController();
    listControllerRef.current = controller;

    const scheduleNext = (items: readonly Workspace[]): void => {
      if (listControllerRef.current === controller) {
        listControllerRef.current = null;
      }
      if (!hasLoadedRef.current || !visibleRef.current) return;
      const delayMs = nextPollDelayMs(items);
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        void refreshRef.current();
      }, delayMs);
      setNextRefresh({ at: Date.now(), delayMs });
    };

    return listWorkspaces(session.accessToken, controller.signal).then(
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
    void refresh();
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
    if (hasLoadedRef.current) void refresh();
  }, [visible, refresh, clearTimer]);

  const retry = useCallback(() => {
    // 처음 불러오기 실패에서만 의미가 있다. 진행 중이면 겹쳐 보내지 않는다(사이드바와 목록 화면의
    // 두 "다시 시도"가 함께 보여도 요청은 하나다).
    if (hasLoadedRef.current || listControllerRef.current !== null) return;
    dispatch({ type: 'retry' });
    void refresh();
  }, [refresh]);

  const refreshNow = useCallback((): Promise<void> => {
    if (!hasLoadedRef.current) return Promise.resolve();
    return refresh();
  }, [refresh]);

  const reload = useCallback(() => {
    // 동작이 새 목록을 기다리는 중이면 그 기다림이 취소돼 처리 중이 조금 먼저 풀린다.
    // 탭이 다시 보일 때의 refresh와 같은 성질이라 받아들인다(020 PLAN).
    void refreshNow();
  }, [refreshNow]);

  // Context 값으로 쓰이므로, 레이아웃이 다른 이유로 다시 그려도 화면이 따라 그리지 않게 묶어 둔다.
  // 숨은 동안은 예약이 지워져 있다. effect에서 상태를 비우지 않고 렌더에서 가린다.
  const shownNextRefresh = visible ? nextRefresh : null;
  return useMemo(
    () => ({
      state,
      nextRefresh: shownNextRefresh,
      retry,
      reload,
      refreshNow,
    }),
    [state, shownNextRefresh, retry, reload, refreshNow],
  );
}
