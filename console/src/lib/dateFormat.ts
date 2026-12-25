import type { CreatedAtView } from '../types/workspace';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;
/** 이 일수부터는 상대 시각 대신 날짜로 쓴다(041 SPEC "만든 시각 칸"). */
const RELATIVE_MAX_DAYS = 30;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

/** 실행 환경 시간대의 `YYYY-MM-DD HH:mm`. */
export function formatLocalDateTime(date: Date): string {
  return (
    `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ` +
    `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
  );
}

/** 실행 환경 시간대의 `YYYY-MM-DD`. */
export function formatLocalDate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** `formatRelativeTime`·`createdAtViewOf`의 입력. */
export type RelativeTimeInput = {
  date: Date;
  /** 지금 시각(ms). */
  now: number;
};

/**
 * 지금과의 차이를 "방금"·"N분 전"·"N시간 전"·"N일 전"으로(내림). 30일 이상이면 로컬 날짜(041 SPEC "만든 시각 칸").
 * 미래 시각(브라우저 시계가 서버보다 늦음)은 "방금"이다.
 */
export function formatRelativeTime({ date, now }: RelativeTimeInput): string {
  const diff = now - date.getTime();
  if (diff < MINUTE_MS) return '방금';
  if (diff < HOUR_MS) return `${Math.floor(diff / MINUTE_MS)}분 전`;
  if (diff < DAY_MS) return `${Math.floor(diff / HOUR_MS)}시간 전`;
  const days = Math.floor(diff / DAY_MS);
  if (days < RELATIVE_MAX_DAYS) return `${days}일 전`;
  return formatLocalDate(date);
}

/** 목록 표 만든 시각 칸의 글자 묶음(보이는 상대 시각, 툴팁의 정확한 시각, `dateTime`). */
export function createdAtViewOf(input: RelativeTimeInput): CreatedAtView {
  return {
    relative: formatRelativeTime(input),
    exact: formatLocalDateTime(input.date),
    iso: input.date.toISOString(),
  };
}
