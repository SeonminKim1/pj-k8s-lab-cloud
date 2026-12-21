import { useCallback, useEffect, useReducer, useRef } from 'react';
import { isAbortError } from '../data/apiClient';
import { sessionRepository } from '../data/sessionRepository';
import {
  deleteWorkspace,
  getWorkspace,
  listWorkspaces,
  startWorkspace,
  stopWorkspace,
  type WorkspaceRequest,
} from '../data/workspaceRepository';
import {
  AppError,
  ErrorCode,
  isAppError,
  toErrorDetail,
} from '../errors/AppError';
import {
  initialWorkspaceListState,
  workspaceListReducer,
  type WorkspaceListState,
} from '../lib/workspaceListReducer';
import { buildNotebookUrl, notebookUrlProblem } from '../lib/notebookUrl';
import { nextPollDelayMs } from '../lib/workspaceStatus';
import type { Workspace } from '../types/workspace';
import { useAuthFailure } from './useAuthFailure';
import { usePageVisible } from './usePageVisible';

/** 목록 화면 hook의 결과. */
export type WorkspaceListHandle = {
  state: WorkspaceListState;
  /** 처음 불러오기 실패에서 다시 부른다. */
  retry: () => void;
  dismissNotice: () => void;
  /**
   * 목록을 바로 다시 부른다(만들기 뒤, 결과를 모를 때). 처음 불러오기가 끝나기 전이면 무시한다.
   * 진행 중인 목록 요청은 취소된다.
   */
  reload: () => void;
  /**
   * 아래 동작은 시작했으면 true를 돌려준다(그 항목의 버튼이 처리 중으로 꺼진다). 화면이 초점을
   * 옮길지 정하는 데 쓴다. 처리 중·세션 없음·삭제 취소·팝업 차단이면 false.
   */
  stop: (name: string) => boolean;
  start: (name: string) => boolean;
  /** 확인 창에서 확인하면 삭제한다. */
  remove: (name: string) => boolean;
  /**
   * 노트북을 새 탭으로 연다. 클릭 핸들러에서 await 없이 불러야 한다(빈 탭을 동기로 열어야
   * 팝업 차단에 걸리지 않는다).
   */
  open: (name: string) => boolean;
};

/** 삭제 전 확인 문구(SPEC "사용자 동작"). */
export function deleteConfirmMessage(name: string): string {
  return `${name}을(를) 삭제할까요? 노트북의 파일도 함께 지워져요.`;
}

function isNotFound(error: unknown): boolean {
  return isAppError(error) && error.code === ErrorCode.WORKSPACE_NOT_FOUND.code;
}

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
  // 동작이 처리 중인 이름. 렌더 전의 연타도 막도록 reducer의 busy와 함께 ref로 둔다.
  const busyRef = useRef(new Set<string>());
  // 동작마다 만든 요청과 열기 중인 빈 탭. 언마운트 때 모두 취소하고 닫는다.
  const actionControllersRef = useRef(new Set<AbortController>());
  const pendingTabsRef = useRef(new Set<Window>());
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
   * 목록을 부른다. 진행 중인 요청과 예약을 지우고 새로 시작한다. 이벤트 핸들러(동작 성공 등)에서도
   * 부른다. `ready` 여부는 보지 않으므로 동작처럼 목록이 보인 뒤에만 생기는 곳에서 부른다.
   * 돌려준 promise는 이 요청의 결과를 반영한 뒤(취소면 그때) 끝난다. 동작은 이것을 기다려
   * 새 목록이 그려질 때 처리 중을 함께 푼다(옛 상태로 버튼이 다시 켜지지 않게).
   */
  const refresh = useCallback((): Promise<void> => {
    if (!mountedRef.current) return Promise.resolve();
    listControllerRef.current?.abort();
    listControllerRef.current = null;
    clearTimer();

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
      timerRef.current = setTimeout(() => {
        timerRef.current = null;
        void refreshRef.current();
      }, nextPollDelayMs(items));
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
    // 다시 대입하지 않는 Set이라 setup에서 잡아 둔 값이 cleanup 때와 같다.
    const actionControllers = actionControllersRef.current;
    const pendingTabs = pendingTabsRef.current;
    const busy = busyRef.current;
    void refresh();
    return () => {
      mountedRef.current = false;
      clearTimer();
      listControllerRef.current?.abort();
      listControllerRef.current = null;
      for (const controller of actionControllers) controller.abort();
      actionControllers.clear();
      for (const tab of pendingTabs) tab.close();
      pendingTabs.clear();
      busy.clear();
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
    // 처음 불러오기 실패 화면에서만 의미가 있다. 진행 중이면 겹쳐 보내지 않는다.
    if (hasLoadedRef.current || listControllerRef.current !== null) return;
    dispatch({ type: 'retry' });
    void refresh();
  }, [refresh]);

  const reload = useCallback(() => {
    // 동작이 새 목록을 기다리는 중이면 그 기다림이 취소돼 처리 중이 조금 먼저 풀린다.
    // 탭이 다시 보일 때의 refresh와 같은 성질이라 받아들인다(PLAN).
    if (!hasLoadedRef.current) return;
    void refresh();
  }, [refresh]);

  const dismissNotice = useCallback(() => {
    dispatch({ type: 'dismissNotice' });
  }, []);

  /**
   * 동작 하나의 공통 흐름. 처리 중이면 무시하고, 세션이 없으면 인증 실패로 보낸다. 아니면 처리 중으로
   * 표시하고 `run`을 시작한다. `run`이 끝나면(취소 제외) 처리 중을 푼다. 시작했으면 true.
   */
  const beginAction = useCallback(
    (
      name: string,
      run: (
        request: WorkspaceRequest & { signal: AbortSignal },
      ) => Promise<void>,
    ): boolean => {
      if (!mountedRef.current || busyRef.current.has(name)) return false;
      const session = sessionRepository.read(Date.now());
      if (session === null) {
        authFailureRef.current(new AppError(ErrorCode.AUTH_INVALID_TOKEN));
        return false;
      }
      const controller = new AbortController();
      busyRef.current.add(name);
      actionControllersRef.current.add(controller);
      dispatch({ type: 'actionStarted', name });
      run({ name, token: session.accessToken, signal: controller.signal })
        .catch(() => {
          // run이 실패를 모두 처리한다. 여기는 예상 못 한 예외(버그)가 처리 중을 남기거나
          // 흔적 없이 사라지지 않게 하는 곳이다. 에러 내용은 화면·로그에 싣지 않는다.
          if (!controller.signal.aborted) {
            dispatch({ type: 'notify', error: ErrorCode.UNKNOWN_ERROR });
          }
        })
        .finally(() => {
          actionControllersRef.current.delete(controller);
          if (controller.signal.aborted) return;
          busyRef.current.delete(name);
          dispatch({ type: 'actionFinished', name });
        });
      return true;
    },
    [],
  );

  /** 동작 실패 처리(SPEC "에러 케이스"). 취소면 아무것도 하지 않는다. */
  const handleActionError = useCallback(
    async (error: unknown, signal: AbortSignal): Promise<void> => {
      if (signal.aborted || isAbortError(error)) return;
      if (authFailureRef.current(error)) return;
      dispatch({ type: 'notify', error: toErrorDetail(error) });
      if (isNotFound(error)) await refresh();
    },
    [refresh],
  );

  /** 중지·시작·삭제: 성공하면 목록을 바로 다시 부른다(화면은 서버 결과로만 그린다). */
  const mutate = useCallback(
    (
      name: string,
      call: (request: WorkspaceRequest) => Promise<void>,
    ): boolean =>
      beginAction(name, async (request) => {
        try {
          await call(request);
        } catch (error) {
          await handleActionError(error, request.signal);
          return;
        }
        // 새 목록이 올 때까지 처리 중으로 둔다(옛 상태에서 같은 동작을 다시 누르지 않게).
        if (!request.signal.aborted) await refresh();
      }),
    [beginAction, handleActionError, refresh],
  );

  const stop = useCallback(
    (name: string) => mutate(name, stopWorkspace),
    [mutate],
  );
  const start = useCallback(
    (name: string) => mutate(name, startWorkspace),
    [mutate],
  );
  const remove = useCallback(
    (name: string) => {
      if (busyRef.current.has(name)) return false;
      if (!window.confirm(deleteConfirmMessage(name))) return false;
      return mutate(name, deleteWorkspace);
    },
    [mutate],
  );

  /**
   * 열기(SPEC "열기 흐름"): 세션 확인 → 빈 탭 → `opener = null` → 상세 → 이동 또는 닫기.
   * 상세와 노트북 토큰은 이 함수의 지역 변수로만 다룬다.
   */
  const open = useCallback(
    (name: string): boolean => {
      if (!mountedRef.current || busyRef.current.has(name)) return false;
      // 세션이 없으면 빈 탭을 열지 않는다. beginAction도 다시 보지만 그 전에 탭을 열면 안 된다.
      if (sessionRepository.read(Date.now()) === null) {
        authFailureRef.current(new AppError(ErrorCode.AUTH_INVALID_TOKEN));
        return false;
      }
      // await 전에 연다. 기능 문자열(noopener)을 주면 null이 와서 막혔는지도, 이동도 할 수 없다.
      const tab = window.open('about:blank', '_blank');
      if (tab === null) {
        dispatch({ type: 'notify', error: ErrorCode.POPUP_BLOCKED });
        return false;
      }
      // 같은 출처의 빈 탭이라 대입된다. 노트북 페이지가 콘솔 탭을 조작하지 못하게 한다.
      tab.opener = null;
      pendingTabsRef.current.add(tab);

      const started = beginAction(name, async (request) => {
        try {
          const detail = await getWorkspace(request);
          if (request.signal.aborted) return;
          const url = buildNotebookUrl(detail);
          // 기다리는 사이 유저가 빈 탭을 닫았으면 이동도 알림도 하지 않는다.
          if (tab.closed) return;
          if (url !== null) {
            pendingTabsRef.current.delete(tab);
            tab.location.href = url;
            return;
          }
          tab.close();
          if (notebookUrlProblem(detail) === 'not_ready') {
            dispatch({
              type: 'notify',
              error: ErrorCode.WORKSPACE_ACCESS_NOT_READY,
            });
            await refresh();
          } else {
            dispatch({ type: 'notify', error: ErrorCode.UNKNOWN_ERROR });
          }
        } catch (error) {
          // 취소(언마운트)면 cleanup이 이미 닫았다. 그 밖에는 여기서 닫는다.
          if (!request.signal.aborted) tab.close();
          await handleActionError(error, request.signal);
        } finally {
          pendingTabsRef.current.delete(tab);
        }
      });
      // 세션이 그 사이 사라져 beginAction이 시작하지 않았으면 빈 탭을 남기지 않는다.
      if (!started) {
        pendingTabsRef.current.delete(tab);
        tab.close();
      }
      return started;
    },
    [beginAction, handleActionError, refresh],
  );

  return { state, retry, dismissNotice, reload, stop, start, remove, open };
}
