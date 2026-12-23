import {
  useCallback,
  useEffect,
  useEffectEvent,
  useReducer,
  useRef,
  useState,
} from 'react';
import { isAbortError } from '../data/apiClient';
import { getQuota } from '../data/quotaRepository';
import { sessionRepository } from '../data/sessionRepository';
import { AppError, ErrorCode, isAppError } from '../errors/AppError';
import {
  initialQuotaState,
  quotaReducer,
  shouldFetchQuota,
  workspaceFingerprint,
} from '../lib/quota';
import type { WorkspacePollingState } from '../lib/workspacePollingReducer';
import type { QuotaState } from '../types/quota';
import type { Workspace } from '../types/workspace';
import { useAuthFailure } from './useAuthFailure';

export type UseQuotaInput = {
  /** 레이아웃 목록 폴링의 처음 불러오기 상태. `ready`일 때만 `items`를 목록 응답으로 본다. */
  load: WorkspacePollingState['load'];
  /** 목록 폴링의 항목. 성공 응답마다 새 배열이 온다(실패면 그대로). */
  items: readonly Workspace[];
};

export type QuotaHandle = {
  state: QuotaState;
  /** 사용량 화면의 "다시 시도": 진행 중인 요청을 취소하고 바로 다시 부른다. */
  retry: () => void;
};

/**
 * 레이아웃의 쿼터(029 SPEC "쿼터 불러오기"). 레이아웃이 한 번 부르고 Context로 나눈다.
 * - 처음 열릴 때 한 번 부른다(목록과 따로).
 * - 목록 폴링의 성공 응답(`items`가 새 배열)마다 `shouldFetchQuota`로 판단해 부른다. 요청이 진행 중이면
 *   넘긴다. 지문·보낸 시각은 성공했을 때만 기록한다(준비 중·실패는 성공한 조회가 아니다).
 * - "다시 시도"만 진행 중인 요청을 취소하고 새로 보낸다. 언마운트 때 취소하고, 취소된 응답은 버린다.
 * - 401은 로그인 화면, `tenant_not_ready`는 준비 중, 그 밖은 실패(값이 있으면 그대로 둔다, reducer).
 */
export function useQuota({ load, items }: UseQuotaInput): QuotaHandle {
  const handleAuthFailure = useAuthFailure();
  const [state, dispatch] = useReducer(quotaReducer, initialQuotaState);
  // 처음 부르기와 "다시 시도"는 이 값을 바꿔 effect로 보낸다(이벤트 핸들러에서 effect event를 부르지 않게).
  const [attempt, setAttempt] = useState(0);
  const controllerRef = useRef<AbortController | null>(null);
  const lastFingerprintRef = useRef<string | null>(null);
  const lastSentAtRef = useRef<number | null>(null);

  const startFetch = useEffectEvent(() => {
    const session = sessionRepository.read(Date.now());
    if (session === null) {
      handleAuthFailure(new AppError(ErrorCode.AUTH_INVALID_TOKEN));
      return;
    }
    // 목록을 아직 받지 못했으면 지문이 없다(null). 그러면 다음 목록 응답에서 한 번 더 부른다.
    const fingerprint = load === 'ready' ? workspaceFingerprint(items) : null;
    const sentAt = Date.now();
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    getQuota({ token: session.accessToken, signal: controller.signal }).then(
      (quota) => {
        if (controller.signal.aborted) return;
        controllerRef.current = null;
        lastFingerprintRef.current = fingerprint;
        lastSentAtRef.current = sentAt;
        dispatch({ type: 'succeeded', quota });
      },
      (error: unknown) => {
        if (controller.signal.aborted || isAbortError(error)) return;
        controllerRef.current = null;
        if (handleAuthFailure(error)) return;
        const notReady =
          isAppError(error) && error.code === ErrorCode.TENANT_NOT_READY.code;
        dispatch({ type: notReady ? 'notReady' : 'failed' });
      },
    );
  });

  const onListResponse = useEffectEvent(() => {
    if (load !== 'ready' || controllerRef.current !== null) return;
    const fingerprint = workspaceFingerprint(items);
    const fetch = shouldFetchQuota({
      hasValue: state.status === 'ready',
      lastFingerprint: lastFingerprintRef.current,
      fingerprint,
      lastSentAt: lastSentAtRef.current,
      now: Date.now(),
    });
    if (fetch) startFetch();
  });

  useEffect(() => {
    startFetch();
  }, [attempt]);

  useEffect(() => {
    onListResponse();
  }, [load, items]);

  useEffect(
    () => () => {
      controllerRef.current?.abort();
      controllerRef.current = null;
    },
    [],
  );

  const retry = useCallback(() => {
    dispatch({ type: 'retried' });
    setAttempt((value) => value + 1);
  }, []);

  return { state, retry };
}
