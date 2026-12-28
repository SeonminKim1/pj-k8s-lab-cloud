import type { ErrorDetail } from '../errors/AppError';

/** 사용량을 보는 달(한국 달). 문자열(`YYYY-MM`)은 URL·API 경계에서만 쓴다. */
export type UsageMonth = {
  /** 1~9999. */
  year: number;
  /** 1~12. */
  month: number;
};

/** 사용 시간과 금액 한 쌍. */
export type UsageAmount = {
  /** 사용 시간(밀리초, 0 이상 정수). */
  usageMs: number;
  /** 원 단위 금액 문자열(`"1234.50"`, 소수 두 자리). 숫자로 바꿔 계산하지 않는다. */
  amount: string;
};

/** 날짜 하나의 합(자기 모든 workspace). */
export type UsageDay = UsageAmount & {
  /** 한국 날짜 `YYYY-MM-DD`. */
  date: string;
};

/** workspace 하나(CR uid 단위)의 그 달 합. 같은 이름이 여러 항목일 수 있다. */
export type UsageWorkspace = UsageAmount & {
  name: string;
  /** 그 달에 사용량이 있는 첫 날짜 `YYYY-MM-DD`. */
  firstDate: string;
  /** 그 달에 사용량이 있는 마지막 날짜 `YYYY-MM-DD`. */
  lastDate: string;
};

/**
 * workspace별 합계의 그 달 금액 비중(053 SPEC "비중 계산").
 * - `none`: 그 달 합계 0원 / `zero`: 그 workspace 0원 / `under`: 0보다 크고 반올림하면 0% / `percent`: 정수 %
 */
export type UsageShare =
  | { kind: 'none' }
  | { kind: 'zero' }
  | { kind: 'under' }
  | { kind: 'percent'; percent: number };

/** 사용량 조회 응답(`GET /api/v1/usage`). */
export type UsageReport = {
  month: UsageMonth;
  total: UsageAmount;
  /** 그 달의 모든 날짜, 1일부터 오름차순. */
  days: UsageDay[];
  /** 서버 순서 그대로. 안 쓴 달이면 빈 배열. */
  workspaces: UsageWorkspace[];
};

/** 상단바의 그 달 합계(`GET /usage`를 `month` 없이 부른 응답의 달과 합계 금액). */
export type MonthlyTotal = {
  month: UsageMonth;
  /** 응답의 `total.amount` 그대로. */
  amount: string;
};

/**
 * 상세 화면 "이번 달 사용"에서 고른 결과(027 SPEC "항목 고르기").
 * - `none`: 이번 달 사용 없음(0) / `one`: 그 항목 / `ambiguous`: 같은 이름으로 다시 만들어 구분할 수 없음
 */
export type MonthUsageSelection =
  { kind: 'none' } | ({ kind: 'one' } & UsageAmount) | { kind: 'ambiguous' };

/** 상세 화면 "이번 달 사용" 영역에 그릴 것(027 SPEC "이번 달 사용"). */
export type MonthUsageView =
  | { status: 'loading' }
  | { status: 'failed'; error: ErrorDetail }
  | { status: 'ready'; selection: MonthUsageSelection };
