import type { Quota, QuotaItem, QuotaState } from '../types/quota';
import type { Workspace } from '../types/workspace';
import { formatBytes, formatCpu } from './workspaceSizeFormat';

/** 마지막으로 성공한 쿼터 요청을 보낸 뒤 이만큼 지나면 다시 부른다(SPEC "부르는 때" ③). */
export const QUOTA_REFRESH_MS = 30_000;

/**
 * 목록 지문: 항목마다 (`name`, `status`, `desiredState`)를 이름순으로 이은 값.
 * 만들기·삭제·시작·중지와 상태 변화가 모두 이 값을 바꾼다(쿼터 사용량은 이 변화에서만 바뀐다).
 */
export function workspaceFingerprint(items: readonly Workspace[]): string {
  return JSON.stringify(
    items
      .map((item) => [item.name, item.status, item.desiredState])
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
}

export type ShouldFetchQuotaInput = {
  /** 성공한 쿼터 값이 있는지(`ready`). */
  hasValue: boolean;
  /** 마지막으로 성공한 요청을 보낼 때의 목록 지문. 없으면 null. */
  lastFingerprint: string | null;
  /** 지금 목록 응답의 지문. */
  fingerprint: string;
  /** 마지막으로 성공한 요청을 보낸 시각(ms). 없으면 null. */
  lastSentAt: number | null;
  now: number;
};

/**
 * 목록 응답이 왔을 때 쿼터를 다시 부를지(SPEC "부르는 때"). 값이 없거나, 지문이 바뀌었거나,
 * 마지막 성공 요청을 보낸 뒤 30초가 지났으면 부른다. 보낸 시각 기준이라 목록 응답 간격(30초 + 지연)마다
 * 빠짐없이 부른다.
 */
export function shouldFetchQuota({
  hasValue,
  lastFingerprint,
  fingerprint,
  lastSentAt,
  now,
}: ShouldFetchQuotaInput): boolean {
  if (!hasValue || lastFingerprint === null || lastSentAt === null) return true;
  if (lastFingerprint !== fingerprint) return true;
  return now - lastSentAt >= QUOTA_REFRESH_MS;
}

export type QuotaAction =
  | { type: 'succeeded'; quota: Quota }
  | { type: 'notReady' }
  | { type: 'failed' }
  | { type: 'retried' };

export const initialQuotaState: QuotaState = { status: 'loading' };

/**
 * 쿼터 상태 전이(SPEC "상태"). 이전 값이 있으면 준비 중·실패·다시 시도에도 `ready`의 마지막 값을 둔다.
 * 다시 시도는 값이 없을 때만 불러오는 중으로 돌린다.
 */
export function quotaReducer(
  state: QuotaState,
  action: QuotaAction,
): QuotaState {
  if (action.type === 'succeeded') {
    return { status: 'ready', quota: action.quota };
  }
  if (state.status === 'ready') return state;
  switch (action.type) {
    case 'notReady':
      return { status: 'notReady' };
    case 'failed':
      return { status: 'failed' };
    case 'retried':
      return state.status === 'loading' ? state : { status: 'loading' };
  }
}

/** 카드 종류(사용량 화면 순서). */
export type QuotaKind = 'workspaces' | 'cpu' | 'memory';

/** 카드 하나를 그리는 글자와 값(SPEC "표시 데이터"). */
export type QuotaCardView = {
  /** 큰 숫자. 한도와 단위가 같으면 단위를 뺀다("1.5"). */
  used: string;
  /** 한도 글자("10개", "2 vCPU"). 화면이 앞에 "/ "를 붙인다. */
  limit: string;
  /** 진행 바 비율 0~1. `limit`이 0이면 1, 넘치면 1에서 자른다. */
  ratio: number;
  /** `used ≥ limit`(`limit` 0 포함). 한도 닿음 색(`--color-limit-*`)과 문장이 바뀐다. */
  reached: boolean;
  /** 남은 양 문장. */
  message: string;
};

const RESOURCE_REACHED_MESSAGE =
  '한도에 닿았어요. 실행 중인 workspace를 중지해야 새로 켤 수 있어요';

function unitOf(text: string): string {
  return text.slice(text.lastIndexOf(' ') + 1);
}

/**
 * 큰 숫자와 한도의 단위가 같으면 큰 숫자에서 단위를 뺀다("1.5 vCPU" + "2 vCPU" → "1.5").
 * 0은 단위가 필요 없다("0 MiB" / "4 GiB" → "0").
 */
function compactUsed(used: string, limit: string): string {
  if (/^0 /.test(used)) return '0';
  const space = used.lastIndexOf(' ');
  if (space < 0 || unitOf(used) !== unitOf(limit)) return used;
  return used.slice(0, space);
}

/** 진행 바 비율(0~1). 0으로 나누지 않는다. */
export function quotaRatio(item: QuotaItem): number {
  if (item.limit === 0) return 1;
  return Math.min(item.used / item.limit, 1);
}

/** 한도에 닿았는지(`used ≥ limit`). */
export function isQuotaReached(item: QuotaItem): boolean {
  return item.used >= item.limit;
}

/** 카드 하나의 글자와 값을 만든다. */
export function quotaCard(kind: QuotaKind, item: QuotaItem): QuotaCardView {
  const remain = item.limit - item.used;
  const ratio = quotaRatio(item);
  const reached = isQuotaReached(item);
  if (kind === 'workspaces') {
    return {
      used: String(item.used),
      limit: `${item.limit}개`,
      ratio,
      reached,
      message:
        remain > 0 ? `${remain}개 더 만들 수 있어요` : '더 만들 수 없어요',
    };
  }
  const format = kind === 'cpu' ? formatCpu : formatBytes;
  const limit = format(item.limit);
  return {
    used: compactUsed(format(item.used), limit),
    limit,
    ratio,
    reached,
    message: remain > 0 ? `${format(remain)} 남음` : RESOURCE_REACHED_MESSAGE,
  };
}

/** 사용량 화면 카드 순서와 쿼터 필드의 짝. */
export function quotaCards(
  quota: Quota,
): { kind: QuotaKind; view: QuotaCardView }[] {
  return [
    { kind: 'workspaces', view: quotaCard('workspaces', quota.workspaces) },
    { kind: 'cpu', view: quotaCard('cpu', quota.cpuMillicores) },
    { kind: 'memory', view: quotaCard('memory', quota.memoryBytes) },
  ];
}

/** 사이드바 폭에 맞춘 짧은 라벨(049 SPEC "사이드바 실행 현황"). */
const SIDEBAR_LABELS: Record<QuotaKind, string> = {
  workspaces: 'Workspace',
  cpu: 'CPU',
  memory: '메모리',
};

/** 사이드바 실행 현황의 한 줄. `limit`·`ratio`가 null이면 한도를 모른다(큰 숫자만, 막대 없음). */
export type SidebarQuotaLine = {
  label: string;
  used: string;
  limit: string | null;
  ratio: number | null;
  reached: boolean;
};

/**
 * 쿼터를 받았을 때 사이드바의 세 줄(Workspace·CPU·메모리). 값과 한도 도달은 사용량 카드와 같은 `quotaCards`다.
 * Workspace 한도는 카드의 "10개" 대신 숫자만("9 / 10") 둔다(043부터의 모양).
 */
export function sidebarQuotaLines(quota: Quota): SidebarQuotaLine[] {
  return quotaCards(quota).map(({ kind, view }) => ({
    label: SIDEBAR_LABELS[kind],
    used: view.used,
    limit: kind === 'workspaces' ? String(quota.workspaces.limit) : view.limit,
    ratio: view.ratio,
    reached: view.reached,
  }));
}

/** 쿼터를 모를 때의 한 줄: 목록으로 센 Workspace 개수만(CPU·메모리 줄 없음). */
export function sidebarCountOnlyLine(total: number): SidebarQuotaLine {
  return {
    label: SIDEBAR_LABELS.workspaces,
    used: String(total),
    limit: null,
    ratio: null,
    reached: false,
  };
}
