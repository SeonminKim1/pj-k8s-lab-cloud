import { describe, expect, it } from 'vitest';
import { parseLoginState } from './loginState';

describe('parseLoginState', () => {
  it.each([null, undefined, 'x', 1])('객체가 아니면(%j) 빈 값', (state) => {
    expect(parseLoginState(state)).toEqual({});
  });

  it('맞는 필드를 모두 옮긴다', () => {
    expect(
      parseLoginState({
        from: '/usage',
        notice: 'session_expired',
        email: 'a@example.com',
      }),
    ).toEqual({
      from: '/usage',
      notice: 'session_expired',
      email: 'a@example.com',
    });
  });

  it('모양이 다른 필드는 버린다', () => {
    expect(
      parseLoginState({
        from: 1,
        notice: 'unknown',
        email: ['a'],
        password: 'secret',
      }),
    ).toEqual({});
  });

  it('signup_login_failed 안내를 받는다', () => {
    expect(parseLoginState({ notice: 'signup_login_failed' })).toEqual({
      notice: 'signup_login_failed',
    });
  });
});
