import type { CreatedAtView } from '../types/workspace';
import { koreaParts } from './koreaTime';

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

/** 목록 표 만든 시각 칸의 글자 묶음(보이는 한국 시각, `dateTime`, 052). */
export function createdAtViewOf(date: Date): CreatedAtView {
  return { text: formatKoreaDateTime(date), iso: date.toISOString() };
}
