import type { Quota } from '../types/quota';
import type { WorkspaceSizeOption } from '../types/workspace';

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

/** 모든 크기가 0개이고 쓰는 것이 있다(요금 화면 표 아래 한 줄, 039에서 옮김). */
export const CAPACITY_FULL_TEXT =
  '지금은 더 실행할 수 없어요. 실행 중인 workspace를 중지하면 자리가 생겨요.';
/** 모두 0개인데 쓰는 것도 없다(실행 한도 자체가 0). 중지해도 자리가 생기지 않는다. */
export const CAPACITY_NO_LIMIT_TEXT =
  '실행 한도가 없어 지금은 실행할 수 없어요. 관리자에게 문의해 주세요.';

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
