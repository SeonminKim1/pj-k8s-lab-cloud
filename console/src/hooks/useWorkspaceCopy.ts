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
import { copyAnnouncement, failureToast } from '../lib/workspaceToast';
import { useAuthFailure } from './useAuthFailure';
import { useToastContext } from './useToastContext';
import { useWorkspacePollingContext } from './useWorkspacePollingContext';

type CopyAction = 'copyUrl' | 'copyToken';

/** 복사됨 표시와 읽기 문장이 남는 시간(053 SPEC "접속 카드"). */
export const COPIED_MS = 2000;

/** 복사 대상별 복사됨 여부. */
export type CopiedState = { url: boolean; token: boolean };

type CopyTarget = keyof CopiedState;

const TARGET_OF: Record<CopyAction, CopyTarget> = {
  copyUrl: 'url',
  copyToken: 'token',
};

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
  /** 대상별로 성공 뒤 2초 동안 true(버튼을 "복사됨"으로 그린다). */
  copied: CopiedState;
  /** 숨긴 `role="status"`에 둘 문장. 마지막 성공에서 2초 뒤 null. */
  announcement: string | null;
};

/**
 * 상세 화면의 URL·토큰 복사(027 SPEC "사용자 동작", "에러 케이스", 053 "접속 카드").
 * - 성공: 토스트 없이 그 대상을 2초 동안 복사됨으로 두고, 읽기 문장 하나를 채운다(마지막 성공에서 2초).
 *   같은 문장이 연달아 와도 다시 읽히게 비운 뒤 다음 틱에 채운다
 * - 실패: 지금처럼 토스트(다시 시도 없음). 그 대상의 복사됨과 그 대상 문장을 지운다
 * - 화면을 떠나면 진행 중인 토큰 요청을 취소하고 타이머를 모두 지운다
 */
export function useWorkspaceCopy(): WorkspaceCopyHandle {
  const handleAuthFailure = useAuthFailure();
  const { show } = useToastContext();
  const { refreshNow } = useWorkspacePollingContext();
  const [copyingToken, setCopyingToken] = useState(false);
  const [copied, setCopied] = useState<CopiedState>({
    url: false,
    token: false,
  });
  const [announcement, setAnnouncement] = useState<string | null>(null);

  // 경로가 바뀌면 handleAuthFailure가 새로 만들어진다. 안정된 콜백이 최신 값을 쓰게 ref에 둔다.
  const authFailureRef = useRef(handleAuthFailure);
  const mountedRef = useRef(false);
  // 렌더 전의 연타도 막는다.
  const copyingRef = useRef(false);
  const controllersRef = useRef(new Set<AbortController>());
  // 대상별 복사됨 타이머와, 읽기 문장(채우기·지우기) 타이머. 문장이 어느 대상의 것인지도 둔다.
  const copiedTimersRef = useRef<
    Partial<Record<CopyTarget, ReturnType<typeof setTimeout>>>
  >({});
  const announceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const announceTargetRef = useRef<CopyTarget | null>(null);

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
      const timers = copiedTimersRef.current;
      for (const timer of Object.values(timers)) clearTimeout(timer);
      copiedTimersRef.current = {};
      if (announceTimerRef.current !== null) {
        clearTimeout(announceTimerRef.current);
      }
      announceTimerRef.current = null;
    };
  }, []);

  /** 그 대상의 복사됨을 끈다. */
  const resetCopied = useCallback((target: CopyTarget): void => {
    clearTimeout(copiedTimersRef.current[target]);
    delete copiedTimersRef.current[target];
    setCopied((prev) => (prev[target] ? { ...prev, [target]: false } : prev));
  }, []);

  /** 읽기 문장을 지운다. `target`을 주면 그 대상의 문장일 때만. */
  const clearAnnouncement = useCallback((target?: CopyTarget): void => {
    if (target !== undefined && announceTargetRef.current !== target) return;
    if (announceTimerRef.current !== null) {
      clearTimeout(announceTimerRef.current);
    }
    announceTimerRef.current = null;
    announceTargetRef.current = null;
    setAnnouncement(null);
  }, []);

  /** 성공: 그 대상을 2초 동안 복사됨으로, 문장은 비운 뒤 다음 틱에 채워 2초 뒤 지운다. */
  const markCopied = useCallback(
    (name: string, action: CopyAction): void => {
      if (!mountedRef.current) return;
      const target = TARGET_OF[action];
      clearTimeout(copiedTimersRef.current[target]);
      setCopied((prev) => (prev[target] ? prev : { ...prev, [target]: true }));
      copiedTimersRef.current[target] = setTimeout(() => {
        delete copiedTimersRef.current[target];
        setCopied((prev) => ({ ...prev, [target]: false }));
      }, COPIED_MS);

      clearAnnouncement();
      announceTargetRef.current = target;
      announceTimerRef.current = setTimeout(() => {
        setAnnouncement(copyAnnouncement(name, action));
        announceTimerRef.current = setTimeout(() => {
          announceTimerRef.current = null;
          announceTargetRef.current = null;
          setAnnouncement(null);
        }, COPIED_MS);
      }, 0);
    },
    [clearAnnouncement],
  );

  /** 실패 토스트. 그 대상의 복사됨·문장을 지운다. 화면을 떠난 뒤에는 띄우지 않는다. */
  const notifyFailure = useCallback(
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
      const target = TARGET_OF[action];
      resetCopied(target);
      clearAnnouncement(target);
      const content = failureToast({
        name,
        action,
        error: toErrorDetail(error),
      });
      show({
        key: content.key,
        tone: content.tone,
        title: content.title,
        detail: content.detail,
        action: null,
      });
    },
    [show, resetCopied, clearAnnouncement],
  );

  const copyUrl = useCallback(
    (name: string, url: string) => {
      writeClipboardText(url).then(
        () => markCopied(name, 'copyUrl'),
        (error: unknown) => notifyFailure({ name, action: 'copyUrl', error }),
      );
    },
    [markCopied, notifyFailure],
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
      // 다시 누르면 복사 중이 되므로 복사됨과 지난 토큰 문장을 바로 끈다(053).
      resetCopied('token');
      clearAnnouncement('token');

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
            markCopied(name, 'copyToken');
          },
          async (error: unknown) => {
            if (controller.signal.aborted || isAbortError(error)) return;
            if (authFailureRef.current(error)) return;
            notifyFailure({ name, action: 'copyToken', error });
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
    [clearAnnouncement, markCopied, notifyFailure, refreshNow, resetCopied],
  );

  return { copyUrl, copyToken, copyingToken, copied, announcement };
}
