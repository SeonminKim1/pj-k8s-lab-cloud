import { describe, expect, it } from 'vitest';
import { resolveRedirect } from './redirect';

describe('resolveRedirect', () => {
  it.each(['/', '/workspaces', '/usage?month=2026-12', '/workspaces/a#top'])(
    '콘솔 경로 %s는 그대로',
    (from) => {
      expect(resolveRedirect(from)).toBe(from);
    },
  );

  it.each([
    ['없음', undefined],
    ['null', null],
    ['숫자', 1],
    ['객체', { pathname: '/usage' }],
    ['빈 문자열', ''],
    ['상대 경로', 'usage'],
    ['외부 URL', 'https://evil.example'],
    ['프로토콜 상대 URL', '//evil.example'],
    ['역슬래시', '/\\evil.example'],
    ['javascript:', 'javascript:alert(1)'],
    ['탭이 섞인 경로', '/\t/evil.example'],
    ['개행이 섞인 경로', '/\n/evil.example'],
    ['로그인 화면', '/login'],
    ['로그인 화면 + query', '/login?x=1'],
    ['가입 화면', '/signup'],
  ])('%s이면 /', (_, from) => {
    expect(resolveRedirect(from)).toBe('/');
  });
});
