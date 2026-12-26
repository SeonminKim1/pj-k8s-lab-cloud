import type { MonthUsageSelection, UsageWorkspace } from '../types/usage';
import { formatKoreaDate } from './dateFormat';

/** `selectMonthUsage`의 입력. */
export type SelectMonthUsageInput = {
  workspaces: readonly UsageWorkspace[];
  name: string;
  createdAt: Date;
};

/**
 * 이번 달 사용량의 workspace별 항목 중 지금 workspace의 것을 고른다(027 SPEC "항목 고르기").
 * 이름이 같고 `firstDate`가 만든 날(한국 날짜) 이후인 항목. 지운 같은 이름의 항목은 `firstDate`가 만든 날 이전이라
 * 걸러진다. 둘 이상이면 같은 날 지우고 다시 만든 경우라 구분하지 않는다.
 */
export function selectMonthUsage({
  workspaces,
  name,
  createdAt,
}: SelectMonthUsageInput): MonthUsageSelection {
  // `YYYY-MM-DD` 문자열은 사전순이 날짜순이다.
  const createdDate = formatKoreaDate(createdAt);
  const matched = workspaces.filter(
    (item) => item.name === name && item.firstDate >= createdDate,
  );
  if (matched.length === 0) return { kind: 'none' };
  if (matched.length > 1) return { kind: 'ambiguous' };
  const [only] = matched;
  return { kind: 'one', usageMs: only.usageMs, amount: only.amount };
}
