import type { QuotaState } from '../types/quota';
import type { SizeLevelView, WorkspaceSizeOption } from '../types/workspace';
import {
  CAPACITY_FULL_TEXT,
  CAPACITY_NO_LIMIT_TEXT,
  capacityBySize,
  remainingCapacity,
} from './workspaceCapacity';
import { formatBytes, formatCpu, formatWon } from './workspaceSizeFormat';
import { sizeLevel } from './workspaceTable';

/** 쿼터를 모를 때 "지금 더 실행" 칸. */
export const PRICING_UNKNOWN_CELL = '—';
/** 쿼터가 준비 중일 때 표 아래 한 줄(049 SPEC "크기별 요금 표"). */
export const PRICING_NOT_READY_TEXT =
  '지금 더 실행할 수 있는 개수는 계정 준비가 끝나면 보여요.';
/** 쿼터를 불러오지 못했을 때 표 아래 한 줄. */
export const PRICING_FAILED_TEXT = '실행 여유를 확인하지 못했어요.';

/** 요금 표의 행 하나. 글자는 그대로 그린다. */
export type PricingRow = {
  size: string;
  level: SizeLevelView | null;
  cpu: string;
  memory: string;
  storage: string;
  pricePerHour: string;
  /** "지금 더 실행": "3개", "제한 없음", 쿼터를 모르면 "—". */
  more: string;
};

/** 요금 표와 표 아래 한 줄(없으면 null). */
export type PricingView = {
  rows: readonly PricingRow[];
  note: string | null;
};

/** `pricingView`의 입력. */
export type PricingViewInput = {
  /** 크기 목록(API 순서). */
  sizes: readonly WorkspaceSizeOption[];
  quota: QuotaState;
};

/** "지금 더 실행" 칸 글자와 표 아래 한 줄(049 SPEC "크기별 요금 표"). 개수는 039의 계산을 그대로 쓴다. */
function capacity({ sizes, quota }: PricingViewInput): {
  more: ReadonlyMap<string, string>;
  note: string | null;
} {
  if (quota.status !== 'ready') {
    const note =
      quota.status === 'notReady'
        ? PRICING_NOT_READY_TEXT
        : quota.status === 'failed'
          ? PRICING_FAILED_TEXT
          : null; // 불러오는 중은 곧 온다.
    return { more: new Map(), note };
  }
  const counts = capacityBySize(remainingCapacity(quota.quota), sizes);
  const more = new Map(
    counts.map(({ size, count }) => [
      size,
      count === null ? '제한 없음' : `${count}개`,
    ]),
  );
  // 빈 크기 목록을 "모두 0개"로 잘못 판정하지 않는다(039).
  if (counts.length === 0 || counts.some((item) => item.count !== 0)) {
    return { more, note: null };
  }
  // 쓰는 것이 없으면(한도 0) 중지해도 자리가 생기지 않는다(039).
  const inUse =
    quota.quota.cpuMillicores.used > 0 || quota.quota.memoryBytes.used > 0;
  return { more, note: inUse ? CAPACITY_FULL_TEXT : CAPACITY_NO_LIMIT_TEXT };
}

/** 요금 화면의 크기별 요금 표(049 SPEC "크기별 요금 표"). 행 순서는 크기 API 순서다. */
export function pricingView(input: PricingViewInput): PricingView {
  const { sizes } = input;
  const order = sizes.map((option) => option.size);
  const { more, note } = capacity(input);
  return {
    rows: sizes.map((option) => ({
      size: option.size,
      level: sizeLevel({ size: option.size, order }),
      cpu: formatCpu(option.cpuMillicores),
      memory: formatBytes(option.memoryBytes),
      storage: formatBytes(option.storageBytes),
      pricePerHour: formatWon(option.pricePerHour),
      more: more.get(option.size) ?? PRICING_UNKNOWN_CELL,
    })),
    note,
  };
}
