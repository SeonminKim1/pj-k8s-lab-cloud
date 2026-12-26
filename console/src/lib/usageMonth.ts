import type { UsageMonth } from '../types/usage';
import { koreaParts } from './koreaTime';

// `\d`는 유니코드 숫자도 받으므로 ASCII 숫자만 쓴다(018과 같은 형식).
const MONTH_PATTERN = /^([0-9]{4})-([0-9]{2})$/;
const DATE_PATTERN = /^([0-9]{4})-([0-9]{2})-([0-9]{2})$/;

const MIN_YEAR = 1;
const MAX_YEAR = 9999;

function pad(value: number, length: number): string {
  return String(value).padStart(length, '0');
}

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/** `YYYY-MM`을 달로 바꾼다. 형식이 틀리거나 범위(`0001-01`~`9999-12`) 밖이면 null. */
export function parseMonth(text: string | null | undefined): UsageMonth | null {
  if (text == null) return null;
  const match = MONTH_PATTERN.exec(text);
  if (match === null) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (year < MIN_YEAR || month < 1 || month > 12) return null;
  return { year, month };
}

/** 달을 URL·API 값 `YYYY-MM`으로 바꾼다. */
export function formatMonthParam({ year, month }: UsageMonth): string {
  return `${pad(year, 4)}-${pad(month, 2)}`;
}

/** 달 제목("2026년 12월"). 달은 한국 달이다. */
export function formatMonthTitle({ year, month }: UsageMonth): string {
  return `${year}년 ${month}월`;
}

/** 그 달의 날짜 수(그레고리력 윤년 규칙). */
export function daysInMonth({ year, month }: UsageMonth): number {
  if (month === 2) return isLeapYear(year) ? 29 : 28;
  return [4, 6, 9, 11].includes(month) ? 30 : 31;
}

/** 그 달의 `day`일을 `YYYY-MM-DD`로 만든다. */
export function formatDateInMonth(month: UsageMonth, day: number): string {
  return `${formatMonthParam(month)}-${pad(day, 2)}`;
}

/** `YYYY-MM-DD`가 그 달의 날짜면 일(1~31), 아니면 null. */
export function dayInMonth(date: string, month: UsageMonth): number | null {
  const match = DATE_PATTERN.exec(date);
  if (match === null) return null;
  if (Number(match[1]) !== month.year || Number(match[2]) !== month.month) {
    return null;
  }
  const day = Number(match[3]);
  if (day < 1 || day > daysInMonth(month)) return null;
  return day;
}

/** 달을 `delta`만큼 옮긴다. `0001-01`~`9999-12` 밖이면 null. */
export function addMonths(month: UsageMonth, delta: number): UsageMonth | null {
  const index = month.year * 12 + (month.month - 1) + delta;
  const year = Math.floor(index / 12);
  if (year < MIN_YEAR || year > MAX_YEAR) return null;
  return { year, month: (index % 12) + 1 };
}

/** 두 달을 비교한다(a가 앞이면 음수, 같으면 0, 뒤면 양수). */
export function compareMonth(a: UsageMonth, b: UsageMonth): number {
  return a.year * 12 + a.month - (b.year * 12 + b.month);
}

/** 주어진 시각의 한국 달. 시각은 부르는 쪽이 넘긴다(lib은 시계를 읽지 않는다). */
export function currentKoreaMonth(now: Date): UsageMonth {
  const { year, month } = koreaParts(now);
  return { year, month };
}
