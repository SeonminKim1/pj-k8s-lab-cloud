import { describe, expect, it } from 'vitest';
import {
  addMonths,
  compareMonth,
  currentKoreaMonth,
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

  it('제목은 연·월만이고 시간대를 적지 않는다', () => {
    expect(formatMonthTitle({ year: 2026, month: 12 })).toBe('2026년 12월');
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

describe('currentKoreaMonth', () => {
  it('한국 달 마지막 순간(UTC 14:59:59.999)은 그 달이다', () => {
    expect(currentKoreaMonth(new Date('2026-12-31T14:59:59.999Z'))).toEqual({
      year: 2026,
      month: 12,
    });
  });

  it('한국 자정(UTC 15:00)부터 다음 달이다(해 넘김)', () => {
    expect(currentKoreaMonth(new Date('2026-12-31T15:00:00.000Z'))).toEqual({
      year: 2027,
      month: 1,
    });
  });

  it('UTC로는 아직 11월 말이어도 한국이 12월 1일이면 12월이다', () => {
    expect(currentKoreaMonth(new Date('2026-11-30T20:00:00Z'))).toEqual({
      year: 2026,
      month: 12,
    });
  });
});
