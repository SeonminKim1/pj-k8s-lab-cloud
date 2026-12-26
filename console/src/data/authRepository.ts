import { AppError, ErrorCode } from '../errors/AppError';
import type { Credentials, CurrentUser, LoginResult } from '../types/auth';
import { requestJson } from './apiClient';

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) {
    throw new AppError(ErrorCode.UNKNOWN_ERROR);
  }
  return value as Record<string, unknown>;
}

/** 가입한다. 2xx면 본문을 보지 않고 성공으로 본다(가입이 이미 끝났으므로). */
export async function signup(
  credentials: Credentials,
  signal?: AbortSignal,
): Promise<void> {
  await requestJson({
    method: 'POST',
    path: '/auth/signup',
    body: credentials,
    signal,
    // 본문을 읽다 연결이 끊겨도 가입은 이미 끝났으므로 성공으로 본다.
    readBody: false,
  });
}

/** 토큰 응답(로그인·체험 로그인). `access_token`이 빈 문자열이거나 `expires_in`이 양의 정수가 아니면 `UNKNOWN_ERROR`. */
function parseLoginResult(value: unknown): LoginResult {
  const body = asRecord(value);
  const { access_token: accessToken, expires_in: expiresIn } = body;
  if (typeof accessToken !== 'string' || accessToken === '') {
    throw new AppError(ErrorCode.UNKNOWN_ERROR);
  }
  if (
    typeof expiresIn !== 'number' ||
    !Number.isSafeInteger(expiresIn) ||
    expiresIn <= 0
  ) {
    throw new AppError(ErrorCode.UNKNOWN_ERROR);
  }
  return { accessToken, expiresIn };
}

/** 로그인한다. 응답 검사는 `parseLoginResult`. */
export async function login(
  credentials: Credentials,
  signal?: AbortSignal,
): Promise<LoginResult> {
  return parseLoginResult(
    await requestJson({
      method: 'POST',
      path: '/auth/login',
      body: credentials,
      signal,
    }),
  );
}

/** 공용 체험 계정으로 로그인한다(본문 없음, 046 SPEC). 응답 검사는 로그인과 같다. */
export async function trialLogin(signal?: AbortSignal): Promise<LoginResult> {
  return parseLoginResult(
    await requestJson({ method: 'POST', path: '/auth/trial', signal }),
  );
}

/** 내 정보를 가져온다. 토큰은 hook이 `sessionRepository`에서 읽어 넘긴다. */
export async function getMe(
  token: string,
  signal?: AbortSignal,
): Promise<CurrentUser> {
  const body = asRecord(
    await requestJson({ method: 'GET', path: '/users/me', token, signal }),
  );
  const { id, email } = body;
  if (typeof id !== 'string' || typeof email !== 'string') {
    throw new AppError(ErrorCode.UNKNOWN_ERROR);
  }
  return { id, email };
}
