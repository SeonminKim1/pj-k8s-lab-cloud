import { useCallback, useEffect, useRef, useState } from 'react';
import { isAbortError } from '../data/apiClient';
import {
  writeClipboardText,
  writeClipboardTextFrom,
} from '../data/clipboardClient';
import { sessionRepository } from '../data/sessionRepository';
import { getWorkspace } from '../data/workspaceRepository';
import {
  AppError,
  ErrorCode,
  isAppError,
  toErrorDetail,
} from '../errors/AppError';
import { failureToast, successToast } from '../lib/workspaceToast';
import { useAuthFailure } from './useAuthFailure';
import { useToastContext } from './useToastContext';
import { useWorkspacePollingContext } from './useWorkspacePollingContext';

type CopyAction = 'copyUrl' | 'copyToken';

/** `useWorkspaceCopy`의 결과. */
export type WorkspaceCopyHandle = {
  /** 접속 URL을 복사한다. 클릭 핸들러에서 await 없이 부른다. */
  copyUrl: (name: string, url: string) => void;
  /**
   * 상세를 불러 노트북 토큰을 복사한다. 클릭 핸들러에서 await 없이 불러야 Safari가 막지 않는다.
   * 토큰은 이 함수 안의 Promise로만 다루고 상태·저장소·토스트에 두지 않는다.
   */
  copyToken: (name: string) => void;
  /** 토큰 복사 요청이 진행 중인지(그동안 토큰 복사 버튼만 끈다). */
  copyingToken: boolean;
};

/**
 * 상세 화면의 URL·토큰 복사(027 SPEC "사용자 동작", "에러 케이스"). 결과는 토스트로 보인다(다시 시도 없음).
 * 화면을 떠나면 진행 중인 토큰 요청을 취소하고 토스트를 띄우지 않는다.
 */
export function useWorkspaceCopy(): WorkspaceCopyHandle {
  const handleAuthFailure = useAuthFailure();
  const { show } = useToastContext();
  const { refreshNow } = useWorkspacePollingContext();
  const [copyingToken, setCopyingToken] = useState(false);

  // 경로가 바뀌면 handleAuthFailure가 새로 만들어진다. 안정된 콜백이 최신 값을 쓰게 ref에 둔다.
  const authFailureRef = useRef(handleAuthFailure);
  const mountedRef = useRef(false);
  // 렌더 전의 연타도 막는다.
  const copyingRef = useRef(false);
  const controllersRef = useRef(new Set<AbortController>());

  useEffect(() => {
    authFailureRef.current = handleAuthFailure;
  });

  useEffect(() => {
    mountedRef.current = true;
    const controllers = controllersRef.current;
    return () => {
      mountedRef.current = false;
      for (const controller of controllers) controller.abort();
      controllers.clear();
      copyingRef.current = false;
    };
  }, []);

  /** 결과 토스트. 화면을 떠난 뒤에는 띄우지 않는다. `error`가 null이면 성공. */
  const notify = useCallback(
    ({
      name,
      action,
      error,
    }: {
      name: string;
      action: CopyAction;
      error: unknown;
    }): void => {
      if (!mountedRef.current) return;
      const content =
        error === null
          ? successToast(name, action)
          : failureToast({ name, action, error: toErrorDetail(error) });
      if (content === null) return;
      show({
        key: content.key,
        tone: content.tone,
        title: content.title,
        detail: content.detail,
        action: null,
      });
    },
    [show],
  );

  const copyUrl = useCallback(
    (name: string, url: string) => {
      writeClipboardText(url).then(
        () => notify({ name, action: 'copyUrl', error: null }),
        (error: unknown) => notify({ name, action: 'copyUrl', error }),
      );
    },
    [notify],
  );

  const copyToken = useCallback(
    (name: string) => {
      if (!mountedRef.current || copyingRef.current) return;
      const session = sessionRepository.read(Date.now());
      if (session === null) {
        authFailureRef.current(new AppError(ErrorCode.AUTH_INVALID_TOKEN));
        return;
      }
      const controller = new AbortController();
      controllersRef.current.add(controller);
      copyingRef.current = true;
      setCopyingToken(true);

      // 토큰이 없으면 거절해 클립보드에 아무것도 쓰지 않는다. 클립보드에 쓸 수 없으면 래퍼가 부르지 않는다.
      const loadToken = (): Promise<string> =>
        getWorkspace({
          name,
          token: session.accessToken,
          signal: controller.signal,
        }).then((detail) => {
          if (detail.token === null) {
            throw new AppError(ErrorCode.WORKSPACE_TOKEN_NOT_READY);
          }
          return detail.token;
        });

      // await 없이 바로 부른다(Safari는 await 뒤의 클립보드 쓰기를 막는다).
      writeClipboardTextFrom(loadToken)
        .then(
          () => {
            if (controller.signal.aborted) return;
            notify({ name, action: 'copyToken', error: null });
          },
          async (error: unknown) => {
            if (controller.signal.aborted || isAbortError(error)) return;
            if (authFailureRef.current(error)) return;
            notify({ name, action: 'copyToken', error });
            if (
              isAppError(error) &&
              error.code === ErrorCode.WORKSPACE_NOT_FOUND.code
            ) {
              await refreshNow();
            }
          },
        )
        .finally(() => {
          controllersRef.current.delete(controller);
          if (controller.signal.aborted) return;
          copyingRef.current = false;
          setCopyingToken(false);
        });
    },
    [notify, refreshNow],
  );

  return { copyUrl, copyToken, copyingToken };
}
