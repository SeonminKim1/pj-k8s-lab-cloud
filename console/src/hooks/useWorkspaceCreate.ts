import {
  useCallback,
  useEffect,
  useReducer,
  useRef,
  type RefObject,
} from 'react';
import { isAbortError } from '../data/apiClient';
import { sessionRepository } from '../data/sessionRepository';
import {
  createWorkspace,
  listWorkspaceSizes,
} from '../data/workspaceRepository';
import { AppError, ErrorCode, toErrorDetail } from '../errors/AppError';
import {
  canSubmit,
  findNameError,
  initialWorkspaceCreateState,
  isResultUnknown,
  workspaceCreateReducer,
  type WorkspaceCreateAction,
  type WorkspaceCreateState,
} from '../lib/workspaceCreateReducer';
import { useAuthFailure } from './useAuthFailure';

/** 만들기 결과를 목록 화면에 알리는 콜백. */
export type WorkspaceCreateOptions = {
  /**
   * 201. 보낸 이름(앞뒤 공백을 지운 값)을 넘긴다. 서버는 받은 이름 그대로 만든다(CR 이름). 화면은 대화상자를
   * 닫고 목록을 다시 읽는다.
   */
  onCreated: (name: string) => void;
  /** 만들어졌는지 모른다(네트워크·서버 오류, 처리 중 닫힘). 화면은 목록을 다시 읽는다. */
  onResultUnknown: () => void;
};

/** 만들기 대화상자 hook이 화면에 넘기는 값. */
export type WorkspaceCreateHandle = {
  state: WorkspaceCreateState;
  /** 이름 칸. 열 때와 이름 칸 에러 때 초점을 준다. */
  nameRef: RefObject<HTMLInputElement | null>;
  editName: (name: string) => void;
  selectSize: (size: string) => void;
  /** 만든다. 크기가 준비되지 않았거나 처리 중이면 무시한다. */
  submit: () => void;
  /** 크기 불러오기 실패에서 다시 부른다. */
  retrySizes: () => void;
};

/**
 * 만들기 대화상자의 흐름(SPEC "UI: workspace 만들기 대화상자", PLAN "설계 결정").
 * - 대화상자가 열릴 때 마운트되고 닫힐 때 언마운트된다. 마운트 때 크기 목록을 부른다.
 * - 상태는 reducer 하나다. 제출할 때 읽을 최신 상태를 `latestRef`에 같은 reducer로 맞춰 둔다
 *   (입력과 제출이 렌더 사이에 함께 일어나도 바뀐 값으로 보낸다).
 * - 연타는 `submittingRef`로 요청 시작 자체를 막는다.
 * - 언마운트하면 요청을 모두 취소한다. 만들기가 진행 중이었으면 결과를 모르므로 `onResultUnknown`.
 *   닫으면 언마운트된다는 전제다(대화상자를 숨겨 다시 쓰지 않는다). 처리 중에 effect만 다시 돌면
 *   reducer의 처리 중이 남는다.
 */
export function useWorkspaceCreate(
  options: WorkspaceCreateOptions,
): WorkspaceCreateHandle {
  const handleAuthFailure = useAuthFailure();
  const [state, dispatch] = useReducer(
    workspaceCreateReducer,
    initialWorkspaceCreateState,
  );
  const latestRef = useRef(initialWorkspaceCreateState);
  const nameRef = useRef<HTMLInputElement>(null);
  const submittingRef = useRef(false);
  const sizesControllerRef = useRef<AbortController | null>(null);
  const createControllerRef = useRef<AbortController | null>(null);
  // 콜백과 인증 실패 처리는 렌더마다 새로 올 수 있다. 응답 콜백·cleanup이 최신 값을 쓰게 ref에 둔다.
  const optionsRef = useRef(options);
  const authFailureRef = useRef(handleAuthFailure);

  useEffect(() => {
    optionsRef.current = options;
    authFailureRef.current = handleAuthFailure;
  });

  const act = useCallback((action: WorkspaceCreateAction) => {
    latestRef.current = workspaceCreateReducer(latestRef.current, action);
    dispatch(action);
  }, []);

  const loadSizes = useCallback(() => {
    sizesControllerRef.current?.abort();
    sizesControllerRef.current = null;
    const session = sessionRepository.read(Date.now());
    if (session === null) {
      authFailureRef.current(new AppError(ErrorCode.AUTH_INVALID_TOKEN));
      return;
    }
    const controller = new AbortController();
    sizesControllerRef.current = controller;
    act({ type: 'sizesLoading' });
    listWorkspaceSizes({
      token: session.accessToken,
      signal: controller.signal,
    }).then(
      (list) => {
        if (controller.signal.aborted) return;
        sizesControllerRef.current = null;
        act({
          type: 'sizesLoaded',
          options: list.items,
          defaultSize: list.defaultSize,
        });
      },
      (error: unknown) => {
        if (controller.signal.aborted || isAbortError(error)) return;
        sizesControllerRef.current = null;
        if (authFailureRef.current(error)) return;
        act({ type: 'sizesFailed', error: toErrorDetail(error) });
      },
    );
  }, [act]);

  // StrictMode의 두 번째 마운트도 여기서 다시 시작한다(cleanup이 첫 요청을 취소했다).
  useEffect(() => {
    loadSizes();
    return () => {
      sizesControllerRef.current?.abort();
      sizesControllerRef.current = null;
      const creating = createControllerRef.current;
      if (creating === null) return;
      // 처리 중에 닫혔다. 서버가 이미 만들었을 수 있으므로 목록을 다시 읽게 한다.
      createControllerRef.current = null;
      submittingRef.current = false;
      creating.abort();
      optionsRef.current.onResultUnknown();
    };
  }, [loadSizes]);

  const { focusNameSeq } = state;
  useEffect(() => {
    nameRef.current?.focus();
  }, [focusNameSeq]);

  const editName = useCallback(
    (name: string) => act({ type: 'editName', name }),
    [act],
  );
  const selectSize = useCallback(
    (size: string) => act({ type: 'selectSize', size }),
    [act],
  );

  const retrySizes = useCallback(() => {
    if (latestRef.current.sizes.status !== 'failed') return;
    loadSizes();
  }, [loadSizes]);

  const submit = useCallback(() => {
    const current = latestRef.current;
    if (submittingRef.current || !canSubmit(current)) return;
    if (current.sizes.status !== 'ready') return;
    const nameError = findNameError(current.name);
    if (nameError !== null) {
      act({ type: 'nameInvalid', error: nameError });
      return;
    }
    const session = sessionRepository.read(Date.now());
    if (session === null) {
      authFailureRef.current(new AppError(ErrorCode.AUTH_INVALID_TOKEN));
      return;
    }
    const controller = new AbortController();
    submittingRef.current = true;
    createControllerRef.current = controller;
    act({ type: 'submit' });

    // 끝나면 진행 중 표시를 먼저 푼다. 콜백이 대화상자를 닫아 cleanup이 돌 때, 끝난 요청을
    // "처리 중에 닫힘"으로 다시 보지 않게 한다.
    const finish = (): boolean => {
      if (controller.signal.aborted) return false;
      createControllerRef.current = null;
      submittingRef.current = false;
      return true;
    };
    // 모바일 키보드가 붙이는 끝 공백 때문에 형식 에러가 나지 않게 앞뒤 공백을 지워 보낸다.
    const name = current.name.trim();
    createWorkspace({
      name,
      size: current.sizes.selected,
      token: session.accessToken,
      signal: controller.signal,
    }).then(
      () => {
        if (!finish()) return;
        act({ type: 'succeeded' });
        optionsRef.current.onCreated(name);
      },
      (error: unknown) => {
        // 우리가 취소하지 않은 AbortError는 원인을 모르는 실패로 본다(UNKNOWN_ERROR, 결과 모름).
        if (!finish()) return;
        if (authFailureRef.current(error)) return;
        const detail = toErrorDetail(error);
        act({ type: 'failed', error: detail });
        if (isResultUnknown(detail.code)) optionsRef.current.onResultUnknown();
      },
    );
  }, [act]);

  return { state, nameRef, editName, selectSize, submit, retrySizes };
}
