/** 쿼터 한 항목(`docs/028-api-quota/spec.md` `QuotaItem`). 둘 다 0 이상의 안전한 정수다. */
export type QuotaItem = {
  /** 지금 사용량. `limit`보다 클 수 있다(한도를 줄이면 이미 있는 것은 지워지지 않는다). */
  used: number;
  /** 한도. 0일 수 있다. */
  limit: number;
};

/** 내 쿼터(`GET /api/v1/quota`). 단위는 크기 API와 같다(밀리코어, 바이트). */
export type Quota = {
  /** workspace 개수. 정리 중인 것도 센다. */
  workspaces: QuotaItem;
  /** 동시 실행 CPU 요청 합(1코어 = 1000). */
  cpuMillicores: QuotaItem;
  /** 동시 실행 메모리 요청 합(바이트). */
  memoryBytes: QuotaItem;
};

/**
 * 레이아웃이 가진 쿼터 상태(SPEC "상태"). 값은 `ready`에만 있다.
 * 이전 값이 있으면 준비 중·실패여도 `ready`의 마지막 값을 그대로 둔다.
 */
export type QuotaState =
  | { status: 'loading' }
  | { status: 'ready'; quota: Quota }
  | { status: 'notReady' }
  | { status: 'failed' };
