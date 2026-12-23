import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { isAbortError } from '../data/apiClient';
import { sessionRepository } from '../data/sessionRepository';
import {
  deleteWorkspace,
  getWorkspace,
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
import { buildNotebookUrl, notebookUrlProblem } from '../lib/notebookUrl';
import {
  initialWorkspaceActionState,
  workspaceListReducer,
  type WorkspaceListState,
} from '../lib/workspaceListReducer';
import { useAuthFailure } from './useAuthFailure';
import { useWorkspacePollingContext } from './useWorkspacePollingContext';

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
 * 목록 화면의 동작(중지·시작·삭제·열기)과 알림. 목록은 레이아웃의 폴링(Context)에서 읽는다.
 * - 동작 뒤에는 폴링의 `refreshNow`를 기다려 새 목록이 그려질 때 처리 중을 함께 푼다.
 * - 목록 화면을 떠나면(언마운트) 진행 중인 동작 요청을 취소하고 빈 탭을 닫는다. 폴링은 이어진다.
 */
export function useWorkspaceList(): WorkspaceListHandle {
  const handleAuthFailure = useAuthFailure();
  const polling = useWorkspacePollingContext();
  // 안정된 함수만 꺼내 의존성에 둔다(polling 객체는 폴링마다 바뀐다).
  const { refreshNow, retry, reload } = polling;
  const [actionState, dispatch] = useReducer(
    workspaceListReducer,
    initialWorkspaceActionState,
  );

  // 경로가 바뀌면 handleAuthFailure가 새로 만들어진다. 안정된 콜백이 최신 값을 쓰게 ref에 둔다.
  const authFailureRef = useRef(handleAuthFailure);
  const mountedRef = useRef(false);
  // 동작이 처리 중인 이름. 렌더 전의 연타도 막도록 reducer의 busy와 함께 ref로 둔다.
  const busyRef = useRef(new Set<string>());
  // 동작마다 만든 요청과 열기 중인 빈 탭. 언마운트 때 모두 취소하고 닫는다.
  const actionControllersRef = useRef(new Set<AbortController>());
  const pendingTabsRef = useRef(new Set<Window>());

  useEffect(() => {
    authFailureRef.current = handleAuthFailure;
  }, [handleAuthFailure]);

  // StrictMode의 두 번째 마운트에서도 다시 켠다(cleanup이 모두 정리했다).
  useEffect(() => {
    mountedRef.current = true;
    // 다시 대입하지 않는 Set이라 setup에서 잡아 둔 값이 cleanup 때와 같다.
    const actionControllers = actionControllersRef.current;
    const pendingTabs = pendingTabsRef.current;
    const busy = busyRef.current;
    return () => {
      mountedRef.current = false;
      for (const controller of actionControllers) controller.abort();
      actionControllers.clear();
      for (const tab of pendingTabs) tab.close();
      pendingTabs.clear();
      busy.clear();
    };
  }, []);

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
      if (isNotFound(error)) await refreshNow();
    },
    [refreshNow],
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
        if (!request.signal.aborted) await refreshNow();
      }),
    [beginAction, handleActionError, refreshNow],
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
            await refreshNow();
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
    [beginAction, handleActionError, refreshNow],
  );

  const state = useMemo<WorkspaceListState>(
    () => ({ ...polling.state, ...actionState }),
    [polling.state, actionState],
  );
  return { state, retry, dismissNotice, reload, stop, start, remove, open };
}
