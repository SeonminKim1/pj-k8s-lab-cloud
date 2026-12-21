import type { AuthNotice, LoginLocationState } from '../types/auth';

const NOTICES: readonly AuthNotice[] = [
  'session_expired',
  'signup_login_failed',
];

function isAuthNotice(value: unknown): value is AuthNotice {
  return NOTICES.some((notice) => notice === value);
}

/**
 * 로그인 화면이 받은 라우터 state를 좁힌다. react-router의 state는 `any`라 캐스팅하지 않고
 * 필드마다 확인하며, 모양이 다른 필드는 버린다. `from`의 경로 검사는 `resolveRedirect`가 한다.
 */
export function parseLoginState(state: unknown): LoginLocationState {
  if (typeof state !== 'object' || state === null) return {};
  const { from, notice, email } = state as Record<string, unknown>;
  const result: LoginLocationState = {};
  if (typeof from === 'string') result.from = from;
  if (isAuthNotice(notice)) result.notice = notice;
  if (typeof email === 'string') result.email = email;
  return result;
}
