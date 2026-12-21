import { useCallback, useEffect, useEffectEvent, useState } from 'react';
import { isAbortError } from '../data/apiClient';
import { getMe } from '../data/authRepository';
import { sessionRepository } from '../data/sessionRepository';
import {
  AppError,
  ErrorCode,
  isAppError,
  type ErrorDetail,
} from '../errors/AppError';
import type { CurrentUser } from '../types/auth';
import { useAuthFailure } from './useAuthFailure';
import { useSession } from './useSession';

/** 내 정보 조회 상태. */
export type CurrentUserState =
  | { status: 'loading' }
  | { status: 'ready'; user: CurrentUser }
  | { status: 'error'; error: ErrorDetail };

/** 첫 화면 hook의 결과. */
export type CurrentUserHandle = {
  state: CurrentUserState;
  /** 에러 상태에서 다시 요청한다. */
  retry: () => void;
  logout: () => void;
};

function toErrorDetail(error: unknown): ErrorDetail {
  return isAppError(error)
    ? { code: error.code, message: error.message }
    : ErrorCode.UNKNOWN_ERROR;
}

/**
 * 내 정보를 가져온다. 토큰이 없거나 만료됐으면 요청하지 않고, 401과 함께 인증 실패로 처리한다.
 * 화면을 떠나면 요청을 취소하고 그 결과는 버린다.
 */
export function useCurrentUser(): CurrentUserHandle {
  const { logout } = useSession();
  const handleAuthFailure = useAuthFailure();
  const [state, setState] = useState<CurrentUserState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  // 경로가 바뀌어 handleAuthFailure가 새로 만들어져도 요청을 다시 보내지 않게 effect 밖에 둔다.
  const onFailure = useEffectEvent((error: unknown) => {
    if (handleAuthFailure(error)) return;
    setState({ status: 'error', error: toErrorDetail(error) });
  });
  // 토큰이 없으면 상태를 바꾸지 않고 로그인 화면으로만 보낸다.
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
    getMe(session.accessToken, controller.signal).then(
      (user) => {
        if (!controller.signal.aborted) setState({ status: 'ready', user });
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

  return { state, retry, logout };
}
