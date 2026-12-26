import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { login, trialLogin } from '../data/authRepository';
import { sessionRepository } from '../data/sessionRepository';
import { ErrorCode, type ErrorDetail } from '../errors/AppError';
import { findLoginError, type AuthFormValues } from '../lib/authValidation';
import { parseLoginState } from '../lib/loginState';
import { resolveRedirect } from '../lib/redirect';
import { createSession } from '../lib/session';
import type { AuthNotice, LoginResult } from '../types/auth';
import { useAuthForm, type AuthFormHandle } from './useAuthForm';

const NOTICE_MESSAGES: Record<AuthNotice, ErrorDetail> = {
  session_expired: ErrorCode.AUTH_INVALID_TOKEN,
  signup_login_failed: ErrorCode.SIGNUP_LOGIN_FAILED,
};

/**
 * 로그인 폼. 들어올 때 받은 라우터 state(`from`·안내·이메일)를 hook 상태로 옮긴 뒤
 * history state를 지운다(새로고침하면 안내가 다시 뜨지 않는다). 성공하면 토큰을 저장하고
 * `from`(검사한 경로)이나 `/`로 간다. 체험하기(`submitAlternate`)도 같은 곳으로 간다.
 */
export function useLoginForm(): AuthFormHandle {
  const navigate = useNavigate();
  const location = useLocation();
  const [entry] = useState(() => parseLoginState(location.state));

  const hasState = location.state !== null && location.state !== undefined;
  const currentPath = location.pathname + location.search;
  useEffect(() => {
    if (hasState) navigate(currentPath, { replace: true, state: null });
  }, [hasState, currentPath, navigate]);

  /** 토큰을 저장하고 들어간다. 로그인과 체험하기가 함께 쓴다. */
  const enter = useCallback(
    (result: LoginResult, signal: AbortSignal) => {
      if (signal.aborted) return;
      // 저장과 이동 사이에 렌더가 끼면 RequireGuest가 먼저 /로 보낼 수 있어 이어서 부른다.
      sessionRepository.save(createSession(result, Date.now()));
      navigate(resolveRedirect(entry.from), { replace: true });
    },
    [entry.from, navigate],
  );

  const run = useCallback(
    async (values: AuthFormValues, signal: AbortSignal) => {
      const credentials = { email: values.email, password: values.password };
      enter(await login(credentials, signal), signal);
    },
    [enter],
  );

  // 체험하기(046): 공용 체험 계정으로 들어간다. 입력은 쓰지 않는다.
  const alternate = useCallback(
    async (signal: AbortSignal) => {
      enter(await trialLogin(signal), signal);
    },
    [enter],
  );

  return useAuthForm({
    initial: {
      email: entry.email,
      notice: entry.notice === undefined ? null : NOTICE_MESSAGES[entry.notice],
    },
    findError: findLoginError,
    run,
    alternate,
  });
}
