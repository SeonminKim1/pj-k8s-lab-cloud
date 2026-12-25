import type { UsageDay, UsageMonth, UsageReport } from '../types/usage';

const AMOUNT_PATTERN = /^([0-9]+)\.([0-9]{2})$/;
const DATE_PATTERN = /^[0-9]{4}-([0-9]{2})-([0-9]{2})$/;

const MINUTE_MS = 60_000;

const integerFormat = new Intl.NumberFormat('ko-KR');
const axisFormat = new Intl.NumberFormat('ko-KR', {
  maximumFractionDigits: 2,
});

function parseDate(date: string): { month: number; day: number } {
  const match = DATE_PATTERN.exec(date);
  if (match === null) throw new Error('날짜 형식이 아니다');
  return { month: Number(match[1]), day: Number(match[2]) };
}

/**
 * 금액 문자열에 천 단위 쉼표와 "원"을 붙인다("1234.50" → "1,234.50원").
 * 숫자로 바꾸지 않는다: 정수 부분만 `BigInt`로 형식을 바꾸고 소수 두 자리는 그대로 둔다.
 * 형식은 repository가 검사했으므로, 틀린 값은 프로그램 오류로 던진다.
 */
export function formatAmount(amount: string): string {
  const match = AMOUNT_PATTERN.exec(amount);
  if (match === null) throw new Error('금액 형식이 아니다');
  return `${integerFormat.format(BigInt(match[1]))}.${match[2]}원`;
}

/**
 * 금액 문자열을 1/100원 단위 정수로 바꾼다(정렬 비교 전용, 042 SPEC "정렬"). float로 바꾸지 않는다.
 * 형식(소수 두 자리)이 아니면 예외다(repository가 검사한 값만 들어온다).
 */
export function amountCents(amount: string): bigint {
  const match = AMOUNT_PATTERN.exec(amount);
  if (match === null) throw new Error('금액 형식이 아니다');
  return BigInt(match[1]) * 100n + BigInt(match[2]);
}

/**
 * 사용 시간을 분으로 내림해 보인다("1시간 30분", "1시간", "45분").
 * 0이면 "0분", 0보다 크고 1분 미만이면 "1분 미만". 표시가 실제보다 많아지지 않게 내림한다.
 */
export function formatDuration(usageMs: number): string {
  if (usageMs === 0) return '0분';
  const minutes = Math.floor(usageMs / MINUTE_MS);
  if (minutes === 0) return '1분 미만';
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest}분`;
  const hoursText = `${integerFormat.format(hours)}시간`;
  return rest === 0 ? hoursText : `${hoursText} ${rest}분`;
}

/**
 * 상단바 금액 앞의 달 표시("12월 사용"). "이번 달"이라고 쓰지 않는다: 달은 UTC라 한국 시간
 * 1일 0~9시에는 서버의 지금 달이 지난달이다(SPEC "상단바 이번 달 금액").
 */
export function formatMonthUsageLabel(month: UsageMonth): string {
  return `${month.month}월 사용`;
}

/** `YYYY-MM-DD`를 "12월 2일"로 보인다. */
export function formatDayLabel(date: string): string {
  const { month, day } = parseDate(date);
  return `${month}월 ${day}일`;
}

/** 쓴 기간("12월 2일 ~ 12월 3일", 같은 날이면 "12월 2일"). */
export function formatPeriod(firstDate: string, lastDate: string): string {
  if (firstDate === lastDate) return formatDayLabel(firstDate);
  return `${formatDayLabel(firstDate)} ~ ${formatDayLabel(lastDate)}`;
}

/** 차트 툴팁 한 줄("12월 2일 · 1시간 30분 · 150.00원"). */
export function formatDayTooltip(day: UsageDay): string {
  return `${formatDayLabel(day.date)} · ${formatDuration(day.usageMs)} · ${formatAmount(day.amount)}`;
}

/** 차트 가로축 눈금: 일 숫자("2026-12-02" → "2"). */
export function formatDayOfMonth(date: string): string {
  return String(parseDate(date).day);
}

/**
 * 차트 세로축 눈금. 차트가 넘기는 숫자(막대 높이용 `Number(amount)`에서 나온 값)를 표시로만 바꾼다.
 * 금액 표시는 `formatAmount`이고, 이 값으로 계산하지 않는다(018 넘김 규칙).
 */
export function formatAxisAmount(value: number): string {
  return `${axisFormat.format(value)}원`;
}

/** 날짜별 값 표에 둘 날(사용 시간이 0보다 큰 날, 날짜 순서 그대로). 0인 날은 차트에서 보인다. */
export function daysWithUsage(days: readonly UsageDay[]): UsageDay[] {
  return days.filter((day) => day.usageMs > 0);
}

/** 그 달에 사용량이 있는가(빈 달이면 차트·표 대신 안내 하나). */
export function hasUsage(report: UsageReport): boolean {
  return report.total.usageMs > 0;
}
