import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError, ErrorCode } from '../errors/AppError';
import { errorResponseExample } from '../test/apiExamples';
import { isAbortError, requestJson } from './apiClient';

const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

function respond(status: number, body: string): void {
  fetchMock.mockResolvedValue(
    new Response(body === '' ? null : body, { status }),
  );
}

async function caught(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('던지지 않았다');
}

async function expectAppError(
  promise: Promise<unknown>,
  code: string,
): Promise<void> {
  const error = await caught(promise);
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
}

describe('requestJson', () => {
  it('/api/v1 아래로 JSON 본문을 보낸다', async () => {
    respond(200, '{"ok":true}');
    await requestJson({
      method: 'POST',
      path: '/auth/login',
      body: { email: 'a' },
    });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/v1/auth/login');
    expect(init?.method).toBe('POST');
    expect(init?.body).toBe('{"email":"a"}');
    expect(init?.headers).toMatchObject({ 'Content-Type': 'application/json' });
    expect(init?.headers).not.toHaveProperty('Authorization');
  });

  it('토큰이 있으면 Bearer 헤더를 붙인다', async () => {
    respond(200, '{}');
    await requestJson({ method: 'GET', path: '/users/me', token: 'tok' });
    const init = fetchMock.mock.calls[0][1];
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer tok' });
    expect(init?.headers).not.toHaveProperty('Content-Type');
    expect(init?.body).toBeUndefined();
  });

  it('2xx면 본문을 돌려준다', async () => {
    respond(201, '{"id":"u1"}');
    await expect(requestJson({ method: 'GET', path: '/x' })).resolves.toEqual({
      id: 'u1',
    });
  });

  it.each([
    ['빈 본문', ''],
    ['JSON 아님', '<html>'],
  ])('2xx인데 %s이면 undefined', async (_, body) => {
    respond(200, body);
    await expect(
      requestJson({ method: 'GET', path: '/x' }),
    ).resolves.toBeUndefined();
  });

  it.each([
    [400, 'user_email_duplicated', ErrorCode.USER_EMAIL_DUPLICATED.code],
    [429, 'auth_rate_limited', ErrorCode.AUTH_RATE_LIMITED.code],
    [401, 'user_invalid_credentials', ErrorCode.USER_INVALID_CREDENTIALS.code],
    [401, 'auth_invalid_token', ErrorCode.AUTH_INVALID_TOKEN.code],
    [400, 'invalid_parameter', ErrorCode.INVALID_PARAMETER.code],
    [500, 'unknown_error', ErrorCode.UNKNOWN_ERROR.code],
    [404, 'something_new', ErrorCode.UNKNOWN_ERROR.code],
  ])('%i {code: %s}이면 %s', async (status, code, expected) => {
    respond(status, JSON.stringify({ ...errorResponseExample(), code }));
    await expectAppError(requestJson({ method: 'GET', path: '/x' }), expected);
  });

  it('에러 문구는 서버 message가 아니라 콘솔 문구다', async () => {
    respond(400, JSON.stringify(errorResponseExample()));
    const error = await caught(requestJson({ method: 'GET', path: '/x' }));
    expect((error as AppError).message).toBe(
      ErrorCode.USER_EMAIL_DUPLICATED.message,
    );
  });

  it.each([
    ['JSON 아님', 500, 'Internal Server Error'],
    ['빈 본문', 500, ''],
    ['code 없음', 400, '{"detail":"x"}'],
    ['code가 문자열 아님', 400, '{"code":1}'],
    ['배열', 400, '[]'],
  ])('실패 응답이 %s이면 UNKNOWN_ERROR', async (_, status, body) => {
    respond(status, body);
    await expectAppError(
      requestJson({ method: 'GET', path: '/x' }),
      ErrorCode.UNKNOWN_ERROR.code,
    );
  });

  it.each([502, 503, 504])(
    '%i은 본문과 상관없이 NETWORK_ERROR',
    async (status) => {
      respond(status, JSON.stringify({ code: 'user_email_duplicated' }));
      await expectAppError(
        requestJson({ method: 'GET', path: '/x' }),
        ErrorCode.NETWORK_ERROR.code,
      );
    },
  );

  it('응답이 없으면 NETWORK_ERROR', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    await expectAppError(
      requestJson({ method: 'GET', path: '/x' }),
      ErrorCode.NETWORK_ERROR.code,
    );
  });

  it('취소는 AbortError 그대로 다시 던진다', async () => {
    fetchMock.mockRejectedValue(new DOMException('aborted', 'AbortError'));
    const error = await caught(requestJson({ method: 'GET', path: '/x' }));
    expect(error).not.toBeInstanceOf(AppError);
    expect(isAbortError(error)).toBe(true);
  });

  it('사유를 넘겨 취소해도 NETWORK_ERROR로 바꾸지 않는다', async () => {
    const controller = new AbortController();
    controller.abort('leave');
    fetchMock.mockRejectedValue('leave');
    const error = await caught(
      requestJson({ method: 'GET', path: '/x', signal: controller.signal }),
    );
    expect(error).toBe('leave');
  });

  it('readBody가 false면 2xx 본문을 읽지 않는다(본문을 읽다 끊겨도 성공)', async () => {
    const response = new Response('{"id":"u1"}', { status: 201 });
    vi.spyOn(response, 'text').mockRejectedValue(new TypeError('network'));
    fetchMock.mockResolvedValue(response);
    await expect(
      requestJson({ method: 'POST', path: '/x', readBody: false }),
    ).resolves.toBeUndefined();
    expect(response.text).not.toHaveBeenCalled();
  });

  it('readBody가 false여도 실패 응답은 본문의 code로 판정한다', async () => {
    respond(400, JSON.stringify({ code: 'user_email_duplicated' }));
    await expectAppError(
      requestJson({ method: 'POST', path: '/x', readBody: false }),
      ErrorCode.USER_EMAIL_DUPLICATED.code,
    );
  });

  it('2xx 본문을 읽다 끊기면 NETWORK_ERROR(본문이 필요한 요청)', async () => {
    const response = new Response('{"id":"u1"}', { status: 200 });
    vi.spyOn(response, 'text').mockRejectedValue(new TypeError('network'));
    fetchMock.mockResolvedValue(response);
    await expectAppError(
      requestJson({ method: 'GET', path: '/x' }),
      ErrorCode.NETWORK_ERROR.code,
    );
  });

  it('signal을 fetch에 넘긴다', async () => {
    respond(200, '{}');
    const controller = new AbortController();
    await requestJson({ method: 'GET', path: '/x', signal: controller.signal });
    expect(fetchMock.mock.calls[0][1]?.signal).toBe(controller.signal);
  });
});
