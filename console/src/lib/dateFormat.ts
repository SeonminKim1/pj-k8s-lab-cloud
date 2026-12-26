import type { CreatedAtView } from '../types/workspace';
import { koreaParts } from './koreaTime';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
/** 이 일수부터는 상대 시각 대신 날짜로 쓴다(041 SPEC "만든 시각 칸"). */
const RELATIVE_MAX_DAYS = 30;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** 한국 시간의 `YYYY-MM-DD HH:mm`(브라우저 시간대와 상관없다). */
export function formatKoreaDateTime(date: Date): string {
  const { hour, minute } = koreaParts(date);
  return `${formatKoreaDate(date)} ${pad2(hour)}:${pad2(minute)}`;
}

/** 한국 시간의 `YYYY-MM-DD`. */
export function formatKoreaDate(date: Date): string {
  const { year, month, day } = koreaParts(date);
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

/** `formatRelativeTime`·`createdAtViewOf`의 입력. */
export type RelativeTimeInput = {
  date: Date;
  /** 지금 시각(ms). */
  now: number;
};

/**
 * 지금과의 차이를 "방금"·"N분 전"·"N시간 전"·"N일 전"으로(내림). 30일 이상이면 한국 날짜(041 SPEC "만든 시각 칸").
 * 미래 시각(브라우저 시계가 서버보다 늦음)은 "방금"이다.
 */
export function formatRelativeTime({ date, now }: RelativeTimeInput): string {
  const diff = now - date.getTime();
  if (diff < MINUTE_MS) return '방금';
  if (diff < HOUR_MS) return `${Math.floor(diff / MINUTE_MS)}분 전`;
  if (diff < DAY_MS) return `${Math.floor(diff / HOUR_MS)}시간 전`;
  const days = Math.floor(diff / DAY_MS);
  if (days < RELATIVE_MAX_DAYS) return `${days}일 전`;
  return formatKoreaDate(date);
}

/** 목록 표 만든 시각 칸의 글자 묶음(보이는 상대 시각, 툴팁의 정확한 시각, `dateTime`). */
export function createdAtViewOf(input: RelativeTimeInput): CreatedAtView {
  return {
    relative: formatRelativeTime(input),
    exact: formatKoreaDateTime(input.date),
    iso: input.date.toISOString(),
  };
}
