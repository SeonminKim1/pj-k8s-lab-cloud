import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { useNavigate } from 'react-router';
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
  type ErrorDetail,
} from '../errors/AppError';
import { buildNotebookUrl, notebookUrlProblem } from '../lib/notebookUrl';
import {
  initialWorkspaceActionState,
  workspaceListReducer,
  type WorkspaceListState,
} from '../lib/workspaceListReducer';
import { availableActions } from '../lib/workspaceStatus';
import {
  actionLabel,
  failureToast,
  isRetryable,
  retrySkippedToast,
  successToast,
  type RetryableAction,
  type WorkspaceToastAction,
  type WorkspaceToastContent,
} from '../lib/workspaceToast';
import type { Workspace } from '../types/workspace';
import type { ToastAction } from '../types/toast';
import { useAuthFailure } from './useAuthFailure';
import { useToastContext } from './useToastContext';
import { useWorkspacePollingContext } from './useWorkspacePollingContext';

/** 목록 화면 hook의 옵션. */
export type WorkspaceListOptions = {
  /**
   * 동작(행 버튼·다시 시도)이 시작돼 그 항목이 처리 중이 됐을 때. 화면이 초점을 행으로 옮기는 데 쓴다
   * (PLAN "초점은 page가 행 요소를 이름으로 찾는다"). 최신 함수를 ref로 부르므로 고정하지 않아도 된다.
   */
  onActionStarted?: (name: string) => void;
  /**
   * 삭제가 받아들여졌을 때(다시 시도의 성공 포함). 주어지면 성공 토스트를 띄우지 않고, 목록 다시 부르기를
   * 기다리지 않은 채 부른다. 상세 화면이 목록으로 옮긴 뒤 목록 화면이 토스트를 띄운다(027 PLAN
   * "삭제 성공은 `onDeleted`로 화면에 넘긴다"). 최신 함수를 ref로 부른다.
   */
  onDeleted?: (name: string) => void;
};

/** 목록 화면 hook의 결과. */
export type WorkspaceListHandle = {
  state: WorkspaceListState;
  /** 처음 불러오기 실패에서 다시 부른다. */
  retry: () => void;
  /**
   * 목록을 바로 다시 부른다(만들기 뒤, 결과를 모를 때). 처음 불러오기가 끝나기 전이면 무시한다.
   * 진행 중인 목록 요청은 취소된다.
   */
  reload: () => void;
  /**
   * 아래 동작은 시작했으면 true를 돌려준다(그 항목의 버튼이 처리 중으로 꺼진다).
   * 처리 중·세션 없음·팝업 차단이면 false.
   */
  stop: (name: string) => boolean;
  start: (name: string) => boolean;
  /** 확인 없이 바로 삭제를 요청한다. 확인(삭제 모달)은 화면이 먼저 받는다. */
  remove: (name: string) => boolean;
  /**
   * 노트북을 새 탭으로 연다. 클릭 핸들러에서 await 없이 불러야 한다(빈 탭을 동기로 열어야
   * 팝업 차단에 걸리지 않는다).
   */
  open: (name: string) => boolean;
  /** 만들기 성공 토스트를 띄운다(만들기 대화상자가 돌려준 이름). */
  notifyCreated: (name: string) => void;
  /** 삭제 성공 토스트를 띄운다(상세 화면에서 삭제하고 목록으로 왔을 때). */
  notifyDeleted: (name: string) => void;
};

function isNotFound(error: unknown): boolean {
  return isAppError(error) && error.code === ErrorCode.WORKSPACE_NOT_FOUND.code;
}

const MUTATIONS: Readonly<
  Record<RetryableAction, (request: WorkspaceRequest) => Promise<void>>
> = {
  stop: stopWorkspace,
  start: startWorkspace,
  delete: deleteWorkspace,
};

/**
 * 목록 화면의 동작(중지·시작·삭제·열기)과 그 결과 토스트. 목록은 레이아웃의 폴링(Context)에서 읽는다.
 * - 동작 뒤에는 폴링의 `refreshNow`를 기다려 새 목록이 그려질 때 처리 중을 함께 푼다.
 * - 결과는 레이아웃의 토스트로 보인다(SPEC "토스트"). 네트워크·500 실패는 다시 시도를 붙인다.
 * - 목록 화면을 떠나면(언마운트) 진행 중인 동작 요청을 취소하고 빈 탭을 닫는다. 폴링은 이어진다.
 */
export function useWorkspaceList(
  options: WorkspaceListOptions = {},
): WorkspaceListHandle {
  const handleAuthFailure = useAuthFailure();
  const polling = useWorkspacePollingContext();
  const toast = useToastContext();
  const navigate = useNavigate();
  // 안정된 함수만 꺼내 의존성에 둔다(polling 객체는 폴링마다 바뀐다).
  const { refreshNow, retry, reload } = polling;
  const { show } = toast;
  const [actionState, dispatch] = useReducer(
    workspaceListReducer,
    initialWorkspaceActionState,
  );

  // 경로가 바뀌면 handleAuthFailure가 새로 만들어진다. 안정된 콜백이 최신 값을 쓰게 ref에 둔다.
  const authFailureRef = useRef(handleAuthFailure);
  const navigateRef = useRef(navigate);
  const onActionStartedRef = useRef(options.onActionStarted);
  const onDeletedRef = useRef(options.onDeleted);
  // 다시 시도가 누르는 시점의 목록으로 판정하도록 최신 목록을 둔다.
  const itemsRef = useRef<readonly Workspace[]>(polling.state.items);
  const mountedRef = useRef(false);
  // 동작이 처리 중인 이름. 렌더 전의 연타도 막도록 reducer의 busy와 함께 ref로 둔다.
  const busyRef = useRef(new Set<string>());
  // 동작마다 만든 요청과 열기 중인 빈 탭. 언마운트 때 모두 취소하고 닫는다.
  const actionControllersRef = useRef(new Set<AbortController>());
  const pendingTabsRef = useRef(new Set<Window>());
  // 실패 토스트의 다시 시도가 부를 함수. mutate → 실패 토스트 → 다시 시도 → mutate로 서로를 가리켜 ref로 끊는다.
  const retryActionRef = useRef<
    (name: string, action: RetryableAction) => void
  >(() => {});

  useEffect(() => {
    authFailureRef.current = handleAuthFailure;
    navigateRef.current = navigate;
    onActionStartedRef.current = options.onActionStarted;
    onDeletedRef.current = options.onDeleted;
    itemsRef.current = polling.state.items;
  });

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

  /** 동작 토스트를 띄운다. lib가 정한 다음 동작 종류에 함수를 붙인다. */
  const showToast = useCallback(
    ({
      name,
      action,
      content,
    }: {
      name: string;
      action: WorkspaceToastAction;
      content: WorkspaceToastContent;
    }): void => {
      let next: ToastAction | null = null;
      if (content.next === 'retry' && isRetryable(action)) {
        next = {
          label: '다시 시도',
          ariaLabel: `${name} ${actionLabel(action)} 다시 시도`,
          navigates: false,
          run: () => retryActionRef.current(name, action),
        };
      } else if (content.next === 'usage') {
        next = {
          label: '사용량 보기',
          ariaLabel: '사용량 보기',
          navigates: true,
          run: () => {
            // 경로가 바뀌면 토스트가 지워지지만 떠난 화면의 함수는 한 번 더 막는다(다시 시도와 같다).
            if (!mountedRef.current) return;
            void navigateRef.current('/usage');
          },
        };
      }
      show({
        key: content.key,
        tone: content.tone,
        title: content.title,
        detail: content.detail,
        action: next,
      });
    },
    [show],
  );

  const showFailure = useCallback(
    ({
      name,
      action,
      error,
    }: {
      name: string;
      action: WorkspaceToastAction;
      error: ErrorDetail;
    }): void =>
      showToast({
        name,
        action,
        content: failureToast({ name, action, error }),
      }),
    [showToast],
  );

  /**
   * 동작 하나의 공통 흐름. 처리 중이면 무시하고, 세션이 없으면 인증 실패로 보낸다. 아니면 처리 중으로
   * 표시하고 `run`을 시작한다. `run`이 끝나면(취소 제외) 처리 중을 푼다. 시작했으면 true.
   */
  const beginAction = useCallback(
    ({
      name,
      action,
      run,
    }: {
      name: string;
      action: WorkspaceToastAction;
      /** `'leaving'`을 돌려주면 화면이 곧 떠나므로 처리 중을 풀지 않는다(언마운트 정리가 맡는다). */
      run: (
        request: WorkspaceRequest & { signal: AbortSignal },
      ) => Promise<void | 'leaving'>;
    }): boolean => {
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
      onActionStartedRef.current?.(name);
      let leaving = false;
      run({ name, token: session.accessToken, signal: controller.signal })
        .then((result) => {
          leaving = result === 'leaving';
        })
        .catch(() => {
          // run이 실패를 모두 처리한다. 여기는 예상 못 한 예외(버그)가 처리 중을 남기거나
          // 흔적 없이 사라지지 않게 하는 곳이다. 에러 내용은 화면·로그에 싣지 않는다.
          if (!controller.signal.aborted) {
            showFailure({ name, action, error: ErrorCode.UNKNOWN_ERROR });
          }
        })
        .finally(() => {
          actionControllersRef.current.delete(controller);
          if (controller.signal.aborted || leaving) return;
          busyRef.current.delete(name);
          dispatch({ type: 'actionFinished', name });
        });
      return true;
    },
    [showFailure],
  );

  /** 동작 실패 처리(SPEC "에러 케이스"). 취소면 아무것도 하지 않는다. */
  const handleActionError = useCallback(
    async ({
      name,
      action,
      error,
      signal,
    }: {
      name: string;
      action: WorkspaceToastAction;
      error: unknown;
      signal: AbortSignal;
    }): Promise<void> => {
      if (signal.aborted || isAbortError(error)) return;
      if (authFailureRef.current(error)) return;
      showFailure({ name, action, error: toErrorDetail(error) });
      if (isNotFound(error)) await refreshNow();
    },
    [refreshNow, showFailure],
  );

  /** 중지·시작·삭제: 성공하면 토스트를 띄우고 목록을 바로 다시 부른다(화면은 서버 결과로만 그린다). */
  const mutate = useCallback(
    (name: string, action: RetryableAction): boolean =>
      beginAction({
        name,
        action,
        run: async (request) => {
          try {
            await MUTATIONS[action](request);
          } catch (error) {
            await handleActionError({
              name,
              action,
              error,
              signal: request.signal,
            });
            return;
          }
          if (request.signal.aborted) return;
          const onDeleted = onDeletedRef.current;
          if (action === 'delete' && onDeleted !== undefined) {
            // 화면이 곧 옮겨 가므로 새 목록을 기다리지 않는다. 폴링은 레이아웃 것이라 이어지고,
            // 옮겨 간 목록 화면에 옛 상태가 남지 않게 바로 다시 부른다. 이동은 transition으로 늦게 반영되므로
            // 그 사이 버튼이 다시 켜지지 않게 처리 중을 남긴다(이 hook은 화면과 함께 언마운트된다).
            void refreshNow();
            onDeleted(name);
            return 'leaving';
          }
          const content = successToast(name, action);
          if (content !== null) showToast({ name, action, content });
          // 새 목록이 올 때까지 처리 중으로 둔다(옛 상태에서 같은 동작을 다시 누르지 않게).
          await refreshNow();
        },
      }),
    [beginAction, handleActionError, refreshNow, showToast],
  );

  /**
   * 다시 시도(SPEC "다시 시도"): 누르는 시점의 목록에서 그 동작이 켜져 있을 때만 다시 보낸다.
   * 꺼져 있거나 항목이 없으면 결과를 가정하지 않고 안내만 띄운다.
   */
  const retryAction = useCallback(
    (name: string, action: RetryableAction): void => {
      if (!mountedRef.current) return;
      const ws = itemsRef.current.find((item) => item.name === name);
      const enabled =
        ws !== undefined &&
        availableActions(ws, busyRef.current.has(name))[action] === 'enabled';
      if (!enabled) {
        showToast({ name, action, content: retrySkippedToast(name, action) });
        return;
      }
      mutate(name, action);
    },
    [mutate, showToast],
  );

  useEffect(() => {
    retryActionRef.current = retryAction;
  }, [retryAction]);

  const stop = useCallback((name: string) => mutate(name, 'stop'), [mutate]);
  const start = useCallback((name: string) => mutate(name, 'start'), [mutate]);
  const remove = useCallback(
    (name: string) => mutate(name, 'delete'),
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
        showFailure({ name, action: 'open', error: ErrorCode.POPUP_BLOCKED });
        return false;
      }
      // 같은 출처의 빈 탭이라 대입된다. 노트북 페이지가 콘솔 탭을 조작하지 못하게 한다.
      tab.opener = null;
      pendingTabsRef.current.add(tab);

      const started = beginAction({
        name,
        action: 'open',
        run: async (request) => {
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
              showFailure({
                name,
                action: 'open',
                error: ErrorCode.WORKSPACE_ACCESS_NOT_READY,
              });
              await refreshNow();
            } else {
              showFailure({
                name,
                action: 'open',
                error: ErrorCode.UNKNOWN_ERROR,
              });
            }
          } catch (error) {
            // 취소(언마운트)면 cleanup이 이미 닫았다. 그 밖에는 여기서 닫는다.
            if (!request.signal.aborted) tab.close();
            await handleActionError({
              name,
              action: 'open',
              error,
              signal: request.signal,
            });
          } finally {
            pendingTabsRef.current.delete(tab);
          }
        },
      });
      // 세션이 그 사이 사라져 beginAction이 시작하지 않았으면 빈 탭을 남기지 않는다.
      if (!started) {
        pendingTabsRef.current.delete(tab);
        tab.close();
      }
      return started;
    },
    [beginAction, handleActionError, refreshNow, showFailure],
  );

  const notifyCreated = useCallback(
    (name: string) => {
      const content = successToast(name, 'create');
      if (content !== null) showToast({ name, action: 'create', content });
    },
    [showToast],
  );

  const notifyDeleted = useCallback(
    (name: string) => {
      const content = successToast(name, 'delete');
      if (content !== null) showToast({ name, action: 'delete', content });
    },
    [showToast],
  );

  const state = useMemo<WorkspaceListState>(
    () => ({ ...polling.state, ...actionState }),
    [polling.state, actionState],
  );
  return {
    state,
    retry,
    reload,
    stop,
    start,
    remove,
    open,
    notifyCreated,
    notifyDeleted,
  };
}
