import { describe, expect, it } from 'vitest';
import type { UsageReport } from '../types/usage';
import {
  amountCents,
  formatAmount,
  formatAxisAmount,
  formatDayLabel,
  formatDayOfMonth,
  formatDayTooltip,
  formatDuration,
  formatMonthUsageLabel,
  formatPeriod,
  daysWithUsage,
  hasUsage,
} from './usageFormat';

const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;

describe('formatAmount', () => {
  it.each([
    ['0.00', '0.00원'],
    ['0.40', '0.40원'],
    ['150.00', '150.00원'],
    ['1234.50', '1,234.50원'],
    ['1000000.05', '1,000,000.05원'],
    // Number로는 정확히 나타낼 수 없는 정수 부분도 그대로 형식을 바꾼다.
    ['12345678901234567890.99', '12,345,678,901,234,567,890.99원'],
  ])('%s → %s', (amount, expected) => {
    expect(formatAmount(amount)).toBe(expected);
  });

  it.each([['1234.5'], ['1234'], ['-1.00'], ['1e3.00'], ['']])(
    '%j은 형식이 아니라 던진다',
    (amount) => {
      expect(() => formatAmount(amount)).toThrow();
    },
  );
});

describe('formatDuration', () => {
  it.each([
    [0, '0분'],
    [1, '1분 미만'],
    [MINUTE_MS - 1, '1분 미만'],
    [MINUTE_MS, '1분'],
    // 분 아래는 내림한다.
    [2 * MINUTE_MS - 1, '1분'],
    [45 * MINUTE_MS, '45분'],
    [HOUR_MS, '1시간'],
    [HOUR_MS + MINUTE_MS - 1, '1시간'],
    [1.5 * HOUR_MS, '1시간 30분'],
    [HOUR_MS - 1, '59분'],
    [7440 * HOUR_MS, '7,440시간'],
  ])('%i ms → %s', (usageMs, expected) => {
    expect(formatDuration(usageMs)).toBe(expected);
  });
});

describe('날짜 표시', () => {
  it('일 이름', () => {
    expect(formatDayLabel('2026-12-02')).toBe('12월 2일');
    expect(formatDayLabel('2026-01-31')).toBe('1월 31일');
  });

  it('기간: 같은 날이면 하나', () => {
    expect(formatPeriod('2026-12-02', '2026-12-02')).toBe('12월 2일');
    expect(formatPeriod('2026-12-02', '2026-12-03')).toBe(
      '12월 2일 ~ 12월 3일',
    );
  });

  it('가로축 눈금은 일 숫자', () => {
    expect(formatDayOfMonth('2026-12-02')).toBe('2');
    expect(formatDayOfMonth('2026-12-31')).toBe('31');
  });
});

describe('formatDayTooltip', () => {
  it('날짜 · 시간 · 금액', () => {
    expect(
      formatDayTooltip({
        date: '2026-12-02',
        usageMs: 1.5 * HOUR_MS,
        amount: '150.00',
      }),
    ).toBe('12월 2일 · 1시간 30분 · 150.00원');
  });

  it('안 쓴 날', () => {
    expect(
      formatDayTooltip({ date: '2026-12-03', usageMs: 0, amount: '0.00' }),
    ).toBe('12월 3일 · 0분 · 0.00원');
  });
});

describe('formatAxisAmount', () => {
  it.each([
    [0, '0원'],
    [37.5, '37.5원'],
    [1200, '1,200원'],
    [0.125, '0.13원'],
  ])('%d → %s', (value, expected) => {
    expect(formatAxisAmount(value)).toBe(expected);
  });
});

describe('hasUsage', () => {
  const report = (usageMs: number): UsageReport => ({
    month: { year: 2026, month: 12 },
    total: { usageMs, amount: '0.00' },
    days: [],
    workspaces: [],
  });

  it('월 사용 시간이 0보다 크면 있다', () => {
    expect(hasUsage(report(1))).toBe(true);
  });

  it('0이면 빈 달', () => {
    expect(hasUsage(report(0))).toBe(false);
  });
});

describe('daysWithUsage', () => {
  it('사용 시간이 0보다 큰 날만 순서대로 남긴다', () => {
    const days = [
      { date: '2026-12-01', usageMs: 0, amount: '0.00' },
      { date: '2026-12-02', usageMs: 1, amount: '0.00' },
      { date: '2026-12-03', usageMs: 0, amount: '0.00' },
      { date: '2026-12-04', usageMs: HOUR_MS, amount: '100.00' },
    ];
    expect(daysWithUsage(days).map((day) => day.date)).toEqual([
      '2026-12-02',
      '2026-12-04',
    ]);
  });
});

describe('formatMonthUsageLabel', () => {
  it('응답의 달을 "N월 사용"으로 보인다', () => {
    expect(formatMonthUsageLabel({ year: 2026, month: 12 })).toBe('12월 사용');
    expect(formatMonthUsageLabel({ year: 2027, month: 1 })).toBe('1월 사용');
  });
});

describe('amountCents', () => {
  it('금액 문자열을 1/100원 정수로 바꾼다', () => {
    expect(amountCents('0.00')).toBe(0n);
    expect(amountCents('1820.35')).toBe(182035n);
    expect(amountCents('9007199254740993.01')).toBe(900719925474099301n);
  });

  it('소수 두 자리 형식이 아니면 예외', () => {
    expect(() => amountCents('1.5')).toThrow();
    expect(() => amountCents('-1.00')).toThrow();
    expect(() => amountCents('1e3')).toThrow();
  });
});
