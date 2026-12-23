import { useCallback, useEffect, useEffectEvent, useState } from 'react';
import { isAbortError } from '../data/apiClient';
import { sessionRepository } from '../data/sessionRepository';
import { getUsage } from '../data/usageRepository';
import {
  AppError,
  ErrorCode,
  toErrorDetail,
  type ErrorDetail,
} from '../errors/AppError';
import type { UsageWorkspace } from '../types/usage';
import { useAuthFailure } from './useAuthFailure';

/** 이번 달 사용 조회 상태. */
export type CurrentMonthUsageState =
  | { status: 'loading' }
  | { status: 'failed'; error: ErrorDetail }
  | { status: 'ready'; workspaces: readonly UsageWorkspace[] };

/** `useCurrentMonthUsage`의 결과. */
export type CurrentMonthUsageHandle = {
  state: CurrentMonthUsageState;
  /** 실패 뒤 다시 부른다. */
  retry: () => void;
};

/**
 * 서버의 이번 달 workspace별 사용량(027 SPEC "이번 달 사용"). 마운트 때 `month` 없이 한 번 부르고 폴링하지 않는다.
 * (시도 횟수) 키의 effect 하나가 요청·취소한다. 401은 로그인 화면으로 보내고, 그 밖의 실패는 `failed`로 둔다.
 */
export function useCurrentMonthUsage(): CurrentMonthUsageHandle {
  const handleAuthFailure = useAuthFailure();
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<CurrentMonthUsageState>({
    status: 'loading',
  });

  const onFailure = useEffectEvent((error: unknown) => {
    if (handleAuthFailure(error)) return;
    setState({ status: 'failed', error: toErrorDetail(error) });
  });
  const onMissingSession = useEffectEvent(() => {
    handleAuthFailure(new AppError(ErrorCode.AUTH_INVALID_TOKEN));
  });

  useEffect(() => {
    const session = sessionRepository.read(Date.now());
    if (session === null) {
      onMissingSession();
      return;
    }
    const controller = new AbortController();
    getUsage({
      token: session.accessToken,
      month: null,
      signal: controller.signal,
    }).then(
      (report) => {
        if (controller.signal.aborted) return;
        setState({ status: 'ready', workspaces: report.workspaces });
      },
      (error: unknown) => {
        if (controller.signal.aborted || isAbortError(error)) return;
        onFailure(error);
      },
    );
    return () => controller.abort();
  }, [attempt]);

  const retry = useCallback(() => {
    setState({ status: 'loading' });
    setAttempt((value) => value + 1);
  }, []);

  return { state, retry };
}
