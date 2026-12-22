import { AppError, ErrorCode } from '../errors/AppError';
import {
  dayInMonth,
  daysInMonth,
  formatDateInMonth,
  formatMonthParam,
  parseMonth,
} from '../lib/usageMonth';
import type {
  UsageAmount,
  UsageDay,
  UsageMonth,
  UsageReport,
  UsageWorkspace,
} from '../types/usage';
import { requestJson } from './apiClient';

// 018 계약: 소수 둘째 자리까지 항상 두 자리. `formatAmount`의 전제다.
const AMOUNT_PATTERN = /^[0-9]+\.[0-9]{2}$/;

function unknownResponse(): AppError {
  return new AppError(ErrorCode.UNKNOWN_ERROR);
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw unknownResponse();
  }
  return value as Record<string, unknown>;
}

function asArray(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw unknownResponse();
  return value;
}

function requireString(value: unknown): string {
  if (typeof value !== 'string') throw unknownResponse();
  return value;
}

function toAmount(value: Record<string, unknown>): UsageAmount {
  const usageMs = value.usage_ms;
  if (
    typeof usageMs !== 'number' ||
    !Number.isSafeInteger(usageMs) ||
    usageMs < 0
  ) {
    throw unknownResponse();
  }
  const amount = requireString(value.amount);
  if (!AMOUNT_PATTERN.test(amount)) throw unknownResponse();
  return { usageMs, amount };
}

/** 그 달 1일부터 하루씩 빠짐없이 오름차순이어야 한다(축으로 그대로 쓴다). */
function toDays(value: unknown, month: UsageMonth): UsageDay[] {
  const items = asArray(value);
  if (items.length !== daysInMonth(month)) throw unknownResponse();
  return items.map((raw, index) => {
    const item = asRecord(raw);
    const date = requireString(item.date);
    if (date !== formatDateInMonth(month, index + 1)) throw unknownResponse();
    return { date, ...toAmount(item) };
  });
}

/** 기간은 그 달의 날짜이고 첫 날짜 ≤ 마지막 날짜여야 한다. */
function toWorkspace(value: unknown, month: UsageMonth): UsageWorkspace {
  const item = asRecord(value);
  const firstDate = requireString(item.first_date);
  const lastDate = requireString(item.last_date);
  const firstDay = dayInMonth(firstDate, month);
  const lastDay = dayInMonth(lastDate, month);
  if (firstDay === null || lastDay === null || firstDay > lastDay) {
    throw unknownResponse();
  }
  return {
    name: requireString(item.name),
    firstDate,
    lastDate,
    ...toAmount(item),
  };
}

/** 사용량 조회 요청. `month`가 null이면 쿼리 없이 보내 서버의 이번 달(UTC)을 받는다. */
export type GetUsageRequest = {
  token: string;
  month: UsageMonth | null;
  signal?: AbortSignal;
};

/**
 * 한 달의 사용량(`GET /usage`). 응답이 계약과 하나라도 다르면 전체를 `UNKNOWN_ERROR`로 본다
 * (일부만 그리면 합계와 차트가 서로 맞지 않는다). 요청한 달과 응답의 달이 달라도 같다.
 */
export async function getUsage({
  token,
  month,
  signal,
}: GetUsageRequest): Promise<UsageReport> {
  const path =
    month === null ? '/usage' : `/usage?month=${formatMonthParam(month)}`;
  const body = asRecord(
    await requestJson({ method: 'GET', path, token, signal }),
  );
  const responseMonth = parseMonth(requireString(body.month));
  if (responseMonth === null) throw unknownResponse();
  if (
    month !== null &&
    formatMonthParam(month) !== formatMonthParam(responseMonth)
  ) {
    throw unknownResponse();
  }
  const total = toAmount(asRecord(body.total));
  const days = toDays(body.days, responseMonth);
  // 018: usage_ms는 정수 합이라 항상 맞는다. 금액은 반올림 차이가 있어 보지 않는다.
  const daysUsageMs = days.reduce((sum, day) => sum + day.usageMs, 0);
  if (daysUsageMs !== total.usageMs) throw unknownResponse();
  const workspaces = asArray(body.workspaces).map((item) =>
    toWorkspace(item, responseMonth),
  );
  return { month: responseMonth, total, days, workspaces };
}
