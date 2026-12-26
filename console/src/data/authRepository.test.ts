import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppError, ErrorCode } from '../errors/AppError';
import { requestJson } from './apiClient';
import {
  loginRequestExample,
  signupRequestExample,
  tokenResponseExample,
  userResponseExample,
} from '../test/apiExamples';
import { getMe, login, signup, trialLogin } from './authRepository';

vi.mock('./apiClient', () => ({ requestJson: vi.fn() }));

const requestMock = vi.mocked(requestJson);

beforeEach(() => {
  requestMock.mockReset();
});

async function expectUnknown(promise: Promise<unknown>): Promise<void> {
  await expect(promise).rejects.toBeInstanceOf(AppError);
  await expect(promise).rejects.toMatchObject({
    code: ErrorCode.UNKNOWN_ERROR.code,
  });
}

describe('signup', () => {
  it('가입 API를 부르고 2xx면 본문을 보지 않는다', async () => {
    requestMock.mockResolvedValue(undefined);
    await expect(signup(signupRequestExample())).resolves.toBeUndefined();
    expect(requestMock).toHaveBeenCalledWith({
      method: 'POST',
      path: '/auth/signup',
      body: signupRequestExample(),
      signal: undefined,
      readBody: false,
    });
  });
});

describe('login', () => {
  it('토큰과 만료 초를 돌려준다', async () => {
    requestMock.mockResolvedValue(tokenResponseExample());
    await expect(login(loginRequestExample())).resolves.toEqual({
      accessToken: 'tok',
      expiresIn: 3600,
    });
    expect(requestMock.mock.calls[0][0]).toMatchObject({
      method: 'POST',
      path: '/auth/login',
      body: loginRequestExample(),
    });
  });

  it.each([
    ['본문 없음', undefined],
    ['토큰 없음', { expires_in: 3600 }],
    ['빈 토큰', { access_token: '', expires_in: 3600 }],
    ['expires_in 0', { access_token: 'tok', expires_in: 0 }],
    ['expires_in 음수', { access_token: 'tok', expires_in: -1 }],
    ['expires_in 소수', { access_token: 'tok', expires_in: 1.5 }],
    ['expires_in 문자열', { access_token: 'tok', expires_in: '3600' }],
  ])('%s이면 UNKNOWN_ERROR', async (_, body) => {
    requestMock.mockResolvedValue(body);
    await expectUnknown(login(loginRequestExample()));
  });
});

describe('trialLogin', () => {
  it('본문 없이 체험 로그인 API를 부르고 토큰과 만료 초를 돌려준다', async () => {
    requestMock.mockResolvedValue(tokenResponseExample());
    await expect(trialLogin()).resolves.toEqual({
      accessToken: 'tok',
      expiresIn: 3600,
    });
    expect(requestMock).toHaveBeenCalledWith({
      method: 'POST',
      path: '/auth/trial',
      signal: undefined,
    });
  });

  it.each([
    ['본문 없음', undefined],
    ['빈 토큰', { access_token: '', expires_in: 3600 }],
    ['expires_in 0', { access_token: 'tok', expires_in: 0 }],
  ])('%s이면 UNKNOWN_ERROR', async (_, body) => {
    requestMock.mockResolvedValue(body);
    await expectUnknown(trialLogin());
  });
});

describe('getMe', () => {
  it('토큰을 실어 내 정보를 가져온다', async () => {
    requestMock.mockResolvedValue(userResponseExample());
    await expect(getMe('tok')).resolves.toEqual({
      id: 'u0123456789ab',
      email: 'a@example.com',
    });
    expect(requestMock.mock.calls[0][0]).toMatchObject({
      method: 'GET',
      path: '/users/me',
      token: 'tok',
    });
  });

  it('모양이 다르면 UNKNOWN_ERROR', async () => {
    requestMock.mockResolvedValue({ id: 'u1' });
    await expectUnknown(getMe('tok'));
  });
});
