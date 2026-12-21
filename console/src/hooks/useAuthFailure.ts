import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { sessionRepository } from '../data/sessionRepository';
import { ErrorCode, isAppError } from '../errors/AppError';
import type { LoginLocationState } from '../types/auth';

/**
 * 인증 실패 처리(console/CLAUDE.md "인증 실패"). 에러가 `AUTH_INVALID_TOKEN`이면 토큰을 지우고
 * 지금 경로를 `from`으로, 세션 만료 안내와 함께 로그인 화면으로 보낸 뒤 true를 돌려준다.
 * 인증이 필요한 API를 부르는 hook은 catch에서 이것을 먼저 부른다.
 */
export function useAuthFailure(): (error: unknown) => boolean {
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.pathname + location.search;
  return useCallback(
    (error: unknown) => {
      if (
        !isAppError(error) ||
        error.code !== ErrorCode.AUTH_INVALID_TOKEN.code
      ) {
        return false;
      }
      sessionRepository.clear();
      const state: LoginLocationState = { from, notice: 'session_expired' };
      navigate('/login', { replace: true, state });
      return true;
    },
    [navigate, from],
  );
}
