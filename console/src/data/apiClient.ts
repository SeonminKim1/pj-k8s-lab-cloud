import { AppError, ErrorCode, errorDetailFromCode } from '../errors/AppError';

/** API 요청 하나. `path`는 `/api/v1` 뒤의 경로(예: `/auth/login`). */
export type ApiRequest = {
  method: 'GET' | 'POST' | 'DELETE';
  path: string;
  body?: unknown;
  /** 있으면 `Authorization: Bearer <token>`을 붙인다. */
  token?: string;
  signal?: AbortSignal;
  /**
   * false면 2xx 본문을 읽지 않고 `undefined`를 돌려준다. 본문을 읽다 연결이 끊겨도
   * 성공으로 끝난다(가입처럼 2xx 자체가 결과인 요청).
   */
  readBody?: boolean;
};

const API_BASE = '/api/v1';

/** 프록시(Vite, Traefik)가 백엔드에 닿지 못했을 때의 상태 코드. */
const GATEWAY_STATUSES = new Set([502, 503, 504]);

/** 요청 취소로 생긴 에러인지 본다. hook은 이 에러를 상태에 반영하지 않는다. */
export function isAbortError(value: unknown): boolean {
  // 실행 환경마다 DOMException 구현이 달라(jsdom, 브라우저) instanceof 대신 이름으로 본다.
  return (
    typeof value === 'object' &&
    value !== null &&
    (value as { name?: unknown }).name === 'AbortError'
  );
}

/** 응답 본문을 JSON으로 읽는다. 비었거나 JSON이 아니면 `undefined`. */
async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  if (text === '') return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** 실패 응답 본문 `{code, message}`의 code를 콘솔 에러 항목으로 바꾼다. */
function errorFromBody(body: unknown): AppError {
  if (typeof body === 'object' && body !== null) {
    const { code } = body as Record<string, unknown>;
    if (typeof code === 'string')
      return new AppError(errorDetailFromCode(code));
  }
  return new AppError(ErrorCode.UNKNOWN_ERROR);
}

/**
 * 같은 출처의 API를 JSON으로 부른다. 2xx면 본문(`unknown`, 읽지 못하면 `undefined`)을 돌려주고,
 * 아니면 spec "응답 → 결과" 표대로 `AppError`를 던진다. 취소는 `AbortError` 그대로 다시 던진다.
 * 요청·응답 본문은 로그에 남기지 않는다(비밀번호가 들어 있다).
 */
export async function requestJson(request: ApiRequest): Promise<unknown> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (request.body !== undefined) headers['Content-Type'] = 'application/json';
  if (request.token !== undefined)
    headers.Authorization = `Bearer ${request.token}`;

  try {
    const response = await fetch(API_BASE + request.path, {
      method: request.method,
      headers,
      body:
        request.body === undefined ? undefined : JSON.stringify(request.body),
      signal: request.signal,
    });
    if (response.ok) {
      return request.readBody === false ? undefined : await readJson(response);
    }
    if (GATEWAY_STATUSES.has(response.status))
      throw new AppError(ErrorCode.NETWORK_ERROR);
    throw errorFromBody(await readJson(response));
  } catch (error) {
    // 취소면 fetch가 던진 값을 그대로 넘긴다. `abort(reason)`이면 AbortError가 아니라 그 사유가 온다.
    if (
      error instanceof AppError ||
      isAbortError(error) ||
      request.signal?.aborted
    ) {
      throw error;
    }
    // fetch가 던지는 TypeError(연결 실패, 오프라인)와 본문을 읽다 끊긴 경우
    throw new AppError(ErrorCode.NETWORK_ERROR, { cause: error });
  }
}
