import { describe, expect, it } from 'vitest';
import { createSession, isSessionValid, parseSession } from './session';

const NOW = 1_800_000_000_000;

describe('parseSession', () => {
  const valid = { accessToken: 'tok', expiresAt: NOW + 1 };

  it('유효한 값은 세션으로 바꾼다', () => {
    expect(parseSession(JSON.stringify(valid), NOW)).toEqual(valid);
  });

  it.each([
    ['값 없음', null],
    ['깨진 JSON', '{'],
    ['JSON null', 'null'],
    ['배열', '[]'],
    ['문자열', '"tok"'],
    ['토큰 없음', JSON.stringify({ expiresAt: NOW + 1 })],
    ['빈 토큰', JSON.stringify({ accessToken: '', expiresAt: NOW + 1 })],
    [
      '토큰이 문자열 아님',
      JSON.stringify({ accessToken: 1, expiresAt: NOW + 1 }),
    ],
    ['만료 시각 없음', JSON.stringify({ accessToken: 'tok' })],
    [
      '만료 시각이 문자열',
      JSON.stringify({ accessToken: 'tok', expiresAt: String(NOW + 1) }),
    ],
  ])('%s이면 null', (_, raw) => {
    expect(parseSession(raw, NOW)).toBeNull();
  });

  it('만료 시각과 지금이 같으면 만료다', () => {
    const raw = JSON.stringify({ accessToken: 'tok', expiresAt: NOW });
    expect(parseSession(raw, NOW)).toBeNull();
  });

  it('만료 시각이 지났으면 null', () => {
    const raw = JSON.stringify({ accessToken: 'tok', expiresAt: NOW - 1 });
    expect(parseSession(raw, NOW)).toBeNull();
  });
});

describe('isSessionValid', () => {
  it('만료 1ms 전까지만 유효하다', () => {
    const session = { accessToken: 'tok', expiresAt: NOW };
    expect(isSessionValid(session, NOW - 1)).toBe(true);
    expect(isSessionValid(session, NOW)).toBe(false);
  });
});

describe('createSession', () => {
  it('받은 시각 + expiresIn초가 만료 시각이다', () => {
    expect(createSession({ accessToken: 'tok', expiresIn: 3600 }, NOW)).toEqual(
      {
        accessToken: 'tok',
        expiresAt: NOW + 3_600_000,
      },
    );
  });
});
