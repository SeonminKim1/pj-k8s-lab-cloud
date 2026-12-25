import type { Quota, QuotaState } from '../types/quota';
import type { WorkspaceSizeOption, WorkspaceSummary } from '../types/workspace';
import { formatBytes, formatCpu } from './workspaceSizeFormat';
import { summaryRunningParts } from './workspaceSummary';

/** 남은 동시 실행 한도. 둘 다 0 이상이다(`used > limit`이면 0). */
export type RemainingCapacity = {
  cpuMillicores: number;
  memoryBytes: number;
};

/** 크기 하나에 더 실행할 수 있는 개수. null이면 제한 없음(요청이 모두 0인 크기). */
export type SizeCapacity = {
  size: string;
  count: number | null;
};

/** 크기별 개수 항목 하나. `strong`은 강조(1개 이상이거나 제한 없음, 044 SPEC). */
export type CapacityPart = {
  text: string;
  strong: boolean;
};

/** "실행 여유와 요금" 카드의 실행 여유 부분(039 SPEC "화면 상태"). */
export type CapacityLine =
  /** 크기별 개수. `parts`는 "small 3개"처럼 항목 하나씩이다. */
  | { kind: 'sizes'; parts: readonly CapacityPart[]; remaining: string }
  /** 모든 크기가 0개. `text`는 쓰는 것이 있으면 중지 안내, 없으면 한도 없음 안내. */
  | { kind: 'full'; text: string; remaining: string }
  /** 쿼터·크기 목록을 몰라 셀 수 없다. */
  | { kind: 'message'; text: string };

/** 카드가 그릴 글자(039 SPEC "표시 데이터"). 줄은 항목 배열이고 화면이 "·"로 잇는다. */
export type CapacityGuideView = {
  summary: readonly string[];
  capacity: CapacityLine;
};

export const CAPACITY_UNKNOWN_TEXT = '아직 확인하지 못했어요.';
export const CAPACITY_NOT_READY_TEXT = '계정을 준비하고 있어요.';
export const CAPACITY_FULL_TEXT =
  '지금은 더 실행할 수 없어요. 실행 중인 workspace를 중지하면 자리가 생겨요.';
/** 모두 0개인데 쓰는 것도 없다(실행 한도 자체가 0). 중지해도 자리가 생기지 않는다. */
export const CAPACITY_NO_LIMIT_TEXT =
  '실행 한도가 없어 지금은 실행할 수 없어요. 관리자에게 문의해 주세요.';
export const WORKSPACE_LIMIT_REACHED_TEXT =
  '더 만들려면 쓰지 않는 workspace를 삭제하세요';
/** 개수 한도가 0이고 지울 것도 없다. */
export const WORKSPACE_NO_LIMIT_TEXT = '새로 만들 수 없어요';

/** 남은 CPU·메모리(0에서 자른다). */
export function remainingCapacity(quota: Quota): RemainingCapacity {
  return {
    cpuMillicores: Math.max(
      quota.cpuMillicores.limit - quota.cpuMillicores.used,
      0,
    ),
    memoryBytes: Math.max(quota.memoryBytes.limit - quota.memoryBytes.used, 0),
  };
}

/** 남은 양으로 몇 개가 들어가는지. 요청이 0이면 그 자원은 막지 않는다(Infinity). */
function fits(remain: number, request: number): number {
  return request === 0 ? Infinity : Math.floor(remain / request);
}

/** 크기 목록 순서대로 더 실행할 수 있는 개수(CPU와 메모리 중 먼저 닿는 쪽). */
export function capacityBySize(
  remaining: RemainingCapacity,
  sizes: readonly WorkspaceSizeOption[],
): SizeCapacity[] {
  return sizes.map((option) => {
    const count = Math.min(
      fits(remaining.cpuMillicores, option.cpuMillicores),
      fits(remaining.memoryBytes, option.memoryBytes),
    );
    return { size: option.size, count: Number.isFinite(count) ? count : null };
  });
}

function capacityLine(
  quota: QuotaState,
  sizes: readonly WorkspaceSizeOption[] | null,
): CapacityLine {
  if (quota.status === 'notReady') {
    return { kind: 'message', text: CAPACITY_NOT_READY_TEXT };
  }
  // 빈 크기 목록을 "모두 0개"로 잘못 판정하지 않는다(SPEC).
  if (quota.status !== 'ready' || sizes === null || sizes.length === 0) {
    return { kind: 'message', text: CAPACITY_UNKNOWN_TEXT };
  }
  const remain = remainingCapacity(quota.quota);
  const remaining = `남은 동시 실행 한도 ${formatCpu(remain.cpuMillicores)} · ${formatBytes(remain.memoryBytes)} 기준이에요.`;
  const counts = capacityBySize(remain, sizes);
  if (counts.every((item) => item.count === 0)) {
    // 쓰는 것이 없으면(한도 0) 중지해도 자리가 생기지 않는다(039 코드 리뷰).
    const inUse =
      quota.quota.cpuMillicores.used > 0 || quota.quota.memoryBytes.used > 0;
    return {
      kind: 'full',
      text: inUse ? CAPACITY_FULL_TEXT : CAPACITY_NO_LIMIT_TEXT,
      remaining,
    };
  }
  return {
    kind: 'sizes',
    // 0개는 강조하지 않는다(핵심 숫자만, 044 SPEC).
    parts: counts.map(({ size, count }) =>
      count === null
        ? { text: `${size} 제한 없음`, strong: true }
        : { text: `${size} ${count}개`, strong: count > 0 },
    ),
    remaining,
  };
}

/** `capacityGuideView`의 입력. */
export type CapacityGuideInput = {
  quota: QuotaState;
  /** 크기 목록(API 순서). 받기 전·실패면 null. */
  sizes: readonly WorkspaceSizeOption[] | null;
  /** 목록 요약(`summarizeWorkspaces`, 사이드바와 같은 값). */
  summary: WorkspaceSummary;
};

/** 카드의 요약 줄과 실행 여유 글자를 만든다. */
export function capacityGuideView({
  quota,
  sizes,
  summary,
}: CapacityGuideInput): CapacityGuideView {
  const parts: string[] = [];
  if (quota.status === 'ready') {
    const { used, limit } = quota.quota.workspaces;
    parts.push(
      `Workspace ${used} / ${limit}개`,
      ...summaryRunningParts(summary),
    );
    // 지울 것이 없으면(한도 0) 삭제 안내 대신 만들 수 없다고만 한다(039 코드 리뷰).
    if (used >= limit) {
      parts.push(
        used > 0 ? WORKSPACE_LIMIT_REACHED_TEXT : WORKSPACE_NO_LIMIT_TEXT,
      );
    }
  } else {
    parts.push(`Workspace ${summary.total}개`, ...summaryRunningParts(summary));
  }
  return { summary: parts, capacity: capacityLine(quota, sizes) };
}
