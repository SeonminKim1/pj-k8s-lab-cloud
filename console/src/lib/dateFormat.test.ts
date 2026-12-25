import { describe, expect, it } from 'vitest';
import {
  createdAtViewOf,
  formatLocalDate,
  formatLocalDateTime,
  formatRelativeTime,
} from './dateFormat';

describe('formatLocalDateTime', () => {
  it('한 자리 월·일·시·분을 0으로 채운다', () => {
    // 로컬 시간으로 만들어 실행 환경 시간대와 상관없이 같은 결과를 본다.
    expect(formatLocalDateTime(new Date(2026, 0, 2, 3, 4, 59))).toBe(
      '2026-01-02 03:04',
    );
  });

  it('두 자리 값과 자정 직전', () => {
    expect(formatLocalDateTime(new Date(2026, 11, 31, 23, 59))).toBe(
      '2026-12-31 23:59',
    );
  });
});

describe('formatLocalDate', () => {
  it('한 자리 월·일을 0으로 채운다', () => {
    expect(formatLocalDate(new Date(2025, 10, 3, 23, 59))).toBe('2025-11-03');
  });
});

describe('formatRelativeTime', () => {
  const created = new Date(2026, 11, 1, 9, 0, 0);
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

  it('30일 이상이면 만든 날의 로컬 날짜', () => {
    expect(at(30 * DAY)).toBe('2026-12-01');
    expect(at(400 * DAY)).toBe('2026-12-01');
  });
});

describe('createdAtViewOf', () => {
  it('상대 시각, 정확한 로컬 시각, ISO를 묶는다', () => {
    const date = new Date(2026, 11, 24, 10, 31, 5);
    expect(
      createdAtViewOf({ date, now: date.getTime() + 3 * 60 * 60_000 }),
    ).toEqual({
      relative: '3시간 전',
      exact: '2026-12-24 10:31',
      iso: date.toISOString(),
    });
  });
});
