import { describe, expect, it } from 'vitest';
import {
  createdAtViewOf,
  formatKoreaDate,
  formatKoreaDateTime,
  formatRelativeTime,
} from './dateFormat';

// 테스트는 TZ=UTC로 돈다(vite.config.ts). 입력은 UTC ISO로 적고 한국 시간 결과를 단언한다.
describe('formatKoreaDateTime', () => {
  it('한 자리 월·일·시·분을 0으로 채운다', () => {
    // UTC 1/1 18:04 = 한국 1/2 03:04
    expect(formatKoreaDateTime(new Date('2026-01-01T18:04:59Z'))).toBe(
      '2026-01-02 03:04',
    );
  });

  it('한국 자정 직전과 자정(UTC 14:59 / 15:00)', () => {
    expect(formatKoreaDateTime(new Date('2026-12-31T14:59:00Z'))).toBe(
      '2026-12-31 23:59',
    );
    expect(formatKoreaDateTime(new Date('2026-12-31T15:00:00Z'))).toBe(
      '2027-01-01 00:00',
    );
  });
});

describe('formatKoreaDate', () => {
  it('UTC로는 전날이어도 한국 날짜', () => {
    expect(formatKoreaDate(new Date('2025-11-02T15:00:00Z'))).toBe(
      '2025-11-03',
    );
  });
});

describe('formatRelativeTime', () => {
  // 한국 2026-12-01 09:00
  const created = new Date('2026-12-01T00:00:00Z');
  const at = (ms: number): string =>
    formatRelativeTime({ date: created, now: created.getTime() + ms });
  const SECOND = 1_000;
  const MINUTE = 60 * SECOND;
  const HOUR = 60 * MINUTE;
  const DAY = 24 * HOUR;

  it('1분 미만은 방금', () => {
    expect(at(0)).toBe('방금');
    expect(at(59 * SECOND)).toBe('방금');
  });

  it('미래 시각(브라우저 시계가 늦음)도 방금', () => {
    expect(at(-5 * MINUTE)).toBe('방금');
  });

  it('1분부터 분, 내림', () => {
    expect(at(60 * SECOND)).toBe('1분 전');
    expect(at(59 * MINUTE + 59 * SECOND)).toBe('59분 전');
  });

  it('1시간부터 시간, 내림', () => {
    expect(at(HOUR)).toBe('1시간 전');
    expect(at(23 * HOUR + 59 * MINUTE)).toBe('23시간 전');
  });

  it('24시간부터 일, 24시간 단위 내림', () => {
    expect(at(DAY)).toBe('1일 전');
    expect(at(29 * DAY + 23 * HOUR)).toBe('29일 전');
  });

  it('30일 이상이면 만든 날의 한국 날짜', () => {
    expect(at(30 * DAY)).toBe('2026-12-01');
    expect(at(400 * DAY)).toBe('2026-12-01');
  });
});

describe('createdAtViewOf', () => {
  it('상대 시각, 정확한 한국 시각, ISO를 묶는다', () => {
    // 한국 12/24 10:31
    const date = new Date('2026-12-24T01:31:05Z');
    expect(
      createdAtViewOf({ date, now: date.getTime() + 3 * 60 * 60_000 }),
    ).toEqual({
      relative: '3시간 전',
      exact: '2026-12-24 10:31',
      iso: date.toISOString(),
    });
  });
});
