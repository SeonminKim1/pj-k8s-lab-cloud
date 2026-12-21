import type { LoginResult, Session } from '../types/auth';

/** 세션이 `now`(epoch ms)에 아직 유효한지 본다. 만료 시각과 같으면 만료다. */
export function isSessionValid(session: Session, now: number): boolean {
  return session.expiresAt > now;
}

/** 저장소의 문자열을 세션으로 바꾼다. 없음·깨진 JSON·모양 다름·만료면 null. */
export function parseSession(raw: string | null, now: number): Session | null {
  if (raw === null) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const { accessToken, expiresAt } = value as Record<string, unknown>;
  if (typeof accessToken !== 'string' || accessToken === '') return null;
  if (typeof expiresAt !== 'number' || !Number.isFinite(expiresAt)) return null;
  const session: Session = { accessToken, expiresAt };
  return isSessionValid(session, now) ? session : null;
}

/** 로그인 응답으로 세션을 만든다. 만료 시각은 응답을 받은 시각 + `expiresIn`초. */
export function createSession(
  result: LoginResult,
  receivedAt: number,
): Session {
  return {
    accessToken: result.accessToken,
    expiresAt: receivedAt + result.expiresIn * 1000,
  };
}
