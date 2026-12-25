import type {
  Workspace,
  WorkspaceSizeOption,
  WorkspaceSummary,
} from '../types/workspace';
import { formatPricePerHour } from './workspaceSizeFormat';

/** 크기 목록을 `size`별 시간당 단가로 바꾼다(`summarizeWorkspaces`의 `prices`). */
export function pricesBySize(
  options: readonly WorkspaceSizeOption[],
): ReadonlyMap<string, number> {
  return new Map(options.map((option) => [option.size, option.pricePerHour]));
}

/** `summarizeWorkspaces`의 입력. */
export type SummarizeWorkspacesInput = {
  items: readonly Workspace[];
  /** 크기별 시간당 단가. 크기 목록을 아직 받지 못했거나 실패했으면 null. */
  prices: ReadonlyMap<string, number> | null;
};

/**
 * 사이드바 요약(SPEC "사이드바 요약 패널").
 * - 실행 중은 서버 `status`가 `running`인 것이다(Ready인 동안 과금되므로 "중지 중"도 넣는다).
 * - 실행 중인 것 가운데 단가를 모르는 것이 있으면 틀린 합계 대신 null을 돌려준다.
 */
export function summarizeWorkspaces({
  items,
  prices,
}: SummarizeWorkspacesInput): WorkspaceSummary {
  const running = items.filter((ws) => ws.status === 'running');
  let pricePerHour: number | null = 0;
  for (const ws of running) {
    const price = prices?.get(ws.size);
    if (price === undefined) {
      pricePerHour = null;
      break;
    }
    pricePerHour += price;
  }
  return { total: items.length, running: running.length, pricePerHour };
}

/**
 * 요약의 실행 중 글자 조각(사이드바와 목록의 "실행 여유와 요금" 카드가 함께 쓴다, 039).
 * 0개면 "과금 중인 workspace 없음", 아니면 "실행 중 n개"와 합계를 알 때만 "시간당 N원".
 */
export function summaryRunningParts(summary: WorkspaceSummary): string[] {
  if (summary.running === 0) return ['과금 중인 workspace 없음'];
  const count = `실행 중 ${summary.running}개`;
  return summary.pricePerHour === null
    ? [count]
    : [count, formatPricePerHour(summary.pricePerHour)];
}
