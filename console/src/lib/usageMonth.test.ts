import { describe, expect, it } from 'vitest';
import {
  addMonths,
  compareMonth,
  currentUtcMonth,
  dayInMonth,
  daysInMonth,
  formatDateInMonth,
  formatMonthParam,
  formatMonthTitle,
  parseMonth,
} from './usageMonth';

describe('parseMonth', () => {
  it.each([
    ['2026-12', { year: 2026, month: 12 }],
    ['2026-01', { year: 2026, month: 1 }],
    ['0001-01', { year: 1, month: 1 }],
    ['9999-12', { year: 9999, month: 12 }],
  ])('%s → 달', (text, expected) => {
    expect(parseMonth(text)).toEqual(expected);
  });

  it.each([
    ['2026-1'],
    ['2026-13'],
    ['2026-00'],
    ['0000-01'],
    [''],
    ['26-12'],
    ['2026-12-01'],
    [' 2026-12'],
    ['2026/12'],
    // 전각·아랍 숫자(`\d`라면 통과한다)
    ['２０２６-１２'],
    ['٢٠٢٦-١٢'],
  ])('%j → null', (text) => {
    expect(parseMonth(text)).toBeNull();
  });

  it('null·undefined → null', () => {
    expect(parseMonth(null)).toBeNull();
    expect(parseMonth(undefined)).toBeNull();
  });
});

describe('formatMonthParam·formatMonthTitle', () => {
  it('YYYY-MM은 자릿수를 채운다', () => {
    expect(formatMonthParam({ year: 2026, month: 3 })).toBe('2026-03');
    expect(formatMonthParam({ year: 1, month: 1 })).toBe('0001-01');
  });

  it('제목에 UTC를 밝힌다', () => {
    expect(formatMonthTitle({ year: 2026, month: 12 })).toBe(
      '2026년 12월 (UTC)',
    );
  });
});

describe('daysInMonth', () => {
  it.each([
    [2026, 1, 31],
    [2026, 2, 28],
    [2024, 2, 29],
    [1900, 2, 28],
    [2000, 2, 29],
    [2026, 4, 30],
    [2026, 6, 30],
    [2026, 9, 30],
    [2026, 11, 30],
    [2026, 12, 31],
  ])('%i-%i → %i일', (year, month, expected) => {
    expect(daysInMonth({ year, month })).toBe(expected);
  });
});

describe('formatDateInMonth·dayInMonth', () => {
  const december = { year: 2026, month: 12 };

  it('날짜 문자열을 만든다', () => {
    expect(formatDateInMonth(december, 2)).toBe('2026-12-02');
  });

  it('그 달의 날짜면 일을 돌려준다', () => {
    expect(dayInMonth('2026-12-01', december)).toBe(1);
    expect(dayInMonth('2026-12-31', december)).toBe(31);
  });

  it.each([
    ['2026-11-30'],
    ['2027-12-01'],
    ['2026-12-32'],
    ['2026-12-00'],
    ['2026-12-1'],
    ['2026-12-01T00:00'],
  ])('%s → null', (date) => {
    expect(dayInMonth(date, december)).toBeNull();
  });

  it('2월 29일은 윤년에만 받는다', () => {
    expect(dayInMonth('2024-02-29', { year: 2024, month: 2 })).toBe(29);
    expect(dayInMonth('2026-02-29', { year: 2026, month: 2 })).toBeNull();
  });
});

describe('addMonths', () => {
  it.each([
    [{ year: 2026, month: 12 }, 1, { year: 2027, month: 1 }],
    [{ year: 2026, month: 1 }, -1, { year: 2025, month: 12 }],
    [{ year: 2026, month: 6 }, -1, { year: 2026, month: 5 }],
    [{ year: 2026, month: 6 }, 0, { year: 2026, month: 6 }],
  ])('%j + %i → %j', (month, delta, expected) => {
    expect(addMonths(month, delta)).toEqual(expected);
  });

  it('범위 밖이면 null', () => {
    expect(addMonths({ year: 1, month: 1 }, -1)).toBeNull();
    expect(addMonths({ year: 9999, month: 12 }, 1)).toBeNull();
  });
});

describe('compareMonth', () => {
  it('앞·같음·뒤', () => {
    const a = { year: 2026, month: 11 };
    const b = { year: 2026, month: 12 };
    expect(compareMonth(a, b)).toBeLessThan(0);
    expect(compareMonth(b, b)).toBe(0);
    expect(compareMonth({ year: 2027, month: 1 }, b)).toBeGreaterThan(0);
  });
});

describe('currentUtcMonth', () => {
  it('UTC 달 마지막 날 23:59는 그 달이다', () => {
    expect(currentUtcMonth(new Date('2026-12-31T23:59:59.999Z'))).toEqual({
      year: 2026,
      month: 12,
    });
  });

  it('다음 날 00:00은 다음 달이다', () => {
    expect(currentUtcMonth(new Date('2027-01-01T00:00:00.000Z'))).toEqual({
      year: 2027,
      month: 1,
    });
  });

  it('한국 시간으로 1월이어도 UTC로는 12월이다', () => {
    expect(currentUtcMonth(new Date('2027-01-01T08:59:00+09:00'))).toEqual({
      year: 2026,
      month: 12,
    });
  });
});
