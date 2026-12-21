import { useCallback } from 'react';
import { useNavigate } from 'react-router';
import { login, signup } from '../data/authRepository';
import { sessionRepository } from '../data/sessionRepository';
import { ErrorCode } from '../errors/AppError';
import { findSignupError, type AuthFormValues } from '../lib/authValidation';
import { createSession } from '../lib/session';
import type { LoginLocationState } from '../types/auth';
import { useAuthForm, type AuthFormHandle } from './useAuthForm';

/** 가입 폼 hook의 결과. */
export type SignupFormHandle = AuthFormHandle & {
  /** 중복 이메일이면 폼 에러 옆에 "로그인" 링크를 보인다. */
  showLoginLink: boolean;
};

/**
 * 가입 폼. 가입에 이어 같은 값으로 로그인하고 `/`로 간다. 가입 실패는 폼 에러다.
 * 가입은 됐는데 로그인만 실패하면 이메일을 채운 로그인 화면으로 보낸다(비밀번호는 넘기지 않는다).
 */
export function useSignupForm(): SignupFormHandle {
  const navigate = useNavigate();

  const run = useCallback(
    async (values: AuthFormValues, signal: AbortSignal) => {
      const credentials = { email: values.email, password: values.password };
      await signup(credentials, signal);
      if (signal.aborted) return;
      let result;
      try {
        result = await login(credentials, signal);
      } catch (error) {
        if (signal.aborted) throw error;
        const state: LoginLocationState = {
          notice: 'signup_login_failed',
          email: values.email,
        };
        navigate('/login', { replace: true, state });
        return;
      }
      if (signal.aborted) return;
      sessionRepository.save(createSession(result, Date.now()));
      navigate('/', { replace: true });
    },
    [navigate],
  );

  const form = useAuthForm({
    initial: {},
    findError: findSignupError,
    run,
  });
  return {
    ...form,
    showLoginLink:
      form.state.formError?.code === ErrorCode.USER_EMAIL_DUPLICATED.code,
  };
}
