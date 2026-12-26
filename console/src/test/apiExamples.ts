import type { ApiExample } from '../types/apiExample.ts';

/*
 * 서버와 주고받는 본문의 올바른 예시 모음(docs/031-api-openapi-snapshot/spec.md "예시 모음").
 * `scripts/apiContract.test.ts`가 모두 `backend/openapi.json`과 대조한다. 그래서 예시는 스키마의 모든 필드를
 * 채우고(선택 필드 포함), 계약을 어기는 값은 여기 두지 않는다(그런 본문은 각 테스트에서 예시를 복사해 고친다).
 * 테스트가 고쳐 쓸 수 있게 함수가 부를 때마다 새 객체를 돌려준다.
 */

const HOUR_MS = 3_600_000;

/** 가입 요청. 콘솔이 보내는 본문 그대로. */
export function signupRequestExample(): { email: string; password: string } {
  return { email: 'a@example.com', password: 'password1' };
}

/** 로그인 요청. */
export function loginRequestExample(): { email: string; password: string } {
  return { email: 'a@example.com', password: 'password1' };
}

/** 가입 응답·내 정보. 콘솔은 가입 응답 본문을 읽지 않는다. */
export function userResponseExample(): {
  id: string;
  email: string;
  created_at: string;
} {
  return {
    id: 'u0123456789ab',
    email: 'a@example.com',
    created_at: '2026-12-17T09:30:00.000Z',
  };
}

/** 로그인 응답. */
export function tokenResponseExample(): {
  access_token: string;
  token_type: string;
  expires_in: number;
} {
  return { access_token: 'tok', token_type: 'bearer', expires_in: 3600 };
}

/** workspace 하나(목록 항목, 생성·중지·시작 응답). */
export function workspaceResponseExample(): {
  name: string;
  type: string;
  size: string;
  desired_state: string;
  status: string;
  reason: string | null;
  stop_reason: string | null;
  url: string | null;
  created_at: string;
} {
  return {
    name: 'ml-practice',
    type: 'notebook',
    size: 'small',
    desired_state: 'running',
    status: 'running',
    reason: null,
    stop_reason: null,
    url: 'http://w1.127.0.0.1.sslip.io:8080/',
    created_at: '2026-12-17T09:30:00.000Z',
  };
}

/** 실패한 workspace. nullable 필드의 다른 쪽(사유 문자열, `url` null)을 계약에 묶는다. */
export function failedWorkspaceResponseExample(): ReturnType<
  typeof workspaceResponseExample
> {
  return {
    ...workspaceResponseExample(),
    status: 'failed',
    reason: 'quota_exceeded',
    url: null,
  };
}

/** 유휴로 자동 중지된 workspace. `stop_reason`의 `idle` 값을 계약에 묶는다. */
export function idleStoppedWorkspaceResponseExample(): ReturnType<
  typeof workspaceResponseExample
> {
  return {
    ...workspaceResponseExample(),
    name: 'stats-lab',
    desired_state: 'stopped',
    status: 'stopped',
    stop_reason: 'idle',
  };
}

/** workspace 상세(목록 항목 + 노트북 토큰). */
export function workspaceDetailResponseExample(): ReturnType<
  typeof workspaceResponseExample
> & { token: string | null } {
  return { ...workspaceResponseExample(), token: 'nb-token' };
}

/** 만들기 요청. 콘솔이 보내는 본문 그대로(타입은 항상 `notebook`). */
export function createWorkspaceRequestExample(): {
  name: string;
  type: string;
  size: string;
} {
  return { name: 'lab1', type: 'notebook', size: 'medium' };
}

/** 크기 프리셋 하나. */
export function workspaceSizeExample(): {
  size: string;
  cpu_millicores: number;
  memory_bytes: number;
  storage_bytes: number;
  price_per_hour: number;
} {
  return {
    size: 'small',
    cpu_millicores: 500,
    memory_bytes: 1073741824,
    storage_bytes: 5368709120,
    price_per_hour: 100,
  };
}

/** 크기 목록(small·medium). */
export function workspaceSizeListResponseExample(): {
  items: ReturnType<typeof workspaceSizeExample>[];
  default_size: string;
} {
  return {
    items: [
      workspaceSizeExample(),
      { ...workspaceSizeExample(), size: 'medium', price_per_hour: 200 },
    ],
    default_size: 'small',
  };
}

type UsageDay = { date: string; usage_ms: number; amount: string };

/** 2026-02(28일)의 사용량. 2일에 1.5시간, 3일에 1시간. */
export function usageResponseExample(): {
  month: string;
  total: { usage_ms: number; amount: string };
  days: UsageDay[];
  workspaces: {
    name: string;
    first_date: string;
    last_date: string;
    usage_ms: number;
    amount: string;
  }[];
} {
  const days: UsageDay[] = Array.from({ length: 28 }, (_, index) => ({
    date: `2026-02-${String(index + 1).padStart(2, '0')}`,
    usage_ms: 0,
    amount: '0.00',
  }));
  days[1] = { date: '2026-02-02', usage_ms: 1.5 * HOUR_MS, amount: '150.00' };
  days[2] = { date: '2026-02-03', usage_ms: HOUR_MS, amount: '100.00' };
  return {
    month: '2026-02',
    total: { usage_ms: 2.5 * HOUR_MS, amount: '250.00' },
    days,
    workspaces: [
      {
        name: 'ml-practice',
        first_date: '2026-02-02',
        last_date: '2026-02-03',
        usage_ms: 2.5 * HOUR_MS,
        amount: '250.00',
      },
    ],
  };
}

const GIB = 1024 ** 3;

/** 쿼터. */
export function quotaResponseExample(): Record<
  'workspaces' | 'cpu_millicores' | 'memory_bytes',
  { used: number; limit: number }
> {
  return {
    workspaces: { used: 3, limit: 10 },
    cpu_millicores: { used: 1500, limit: 2000 },
    memory_bytes: { used: 3 * GIB, limit: 4 * GIB },
  };
}

/** 에러 본문(모든 4xx·5xx가 같은 모양). */
export function errorResponseExample(): { code: string; message: string } {
  return { code: 'user_email_duplicated', message: '서버 문구' };
}

const WORKSPACE = '/api/v1/workspaces/{name}';

/** 대조할 예시 전부. operation은 스냅샷의 경로 키 그대로. */
export const API_EXAMPLES: readonly ApiExample[] = [
  {
    operation: 'POST /api/v1/auth/signup',
    direction: 'request',
    body: signupRequestExample(),
  },
  {
    operation: 'POST /api/v1/auth/signup',
    direction: 'response',
    status: 201,
    body: userResponseExample(),
  },
  {
    operation: 'POST /api/v1/auth/login',
    direction: 'request',
    body: loginRequestExample(),
  },
  {
    operation: 'POST /api/v1/auth/login',
    direction: 'response',
    status: 200,
    body: tokenResponseExample(),
  },
  {
    operation: 'POST /api/v1/auth/trial',
    direction: 'response',
    status: 200,
    body: tokenResponseExample(),
  },
  {
    operation: 'GET /api/v1/users/me',
    direction: 'response',
    status: 200,
    body: userResponseExample(),
  },
  {
    operation: 'GET /api/v1/workspaces',
    direction: 'response',
    status: 200,
    body: {
      items: [
        workspaceResponseExample(),
        failedWorkspaceResponseExample(),
        idleStoppedWorkspaceResponseExample(),
      ],
    },
  },
  {
    operation: 'POST /api/v1/workspaces',
    direction: 'request',
    body: createWorkspaceRequestExample(),
  },
  {
    operation: 'POST /api/v1/workspaces',
    direction: 'response',
    status: 201,
    body: workspaceResponseExample(),
  },
  {
    operation: `GET ${WORKSPACE}`,
    direction: 'response',
    status: 200,
    body: workspaceDetailResponseExample(),
  },
  { operation: `DELETE ${WORKSPACE}`, direction: 'response', status: 204 },
  {
    operation: `POST ${WORKSPACE}/stop`,
    direction: 'response',
    status: 200,
    body: {
      ...workspaceResponseExample(),
      desired_state: 'stopped',
      stop_reason: 'user',
    },
  },
  {
    operation: `POST ${WORKSPACE}/start`,
    direction: 'response',
    status: 200,
    body: workspaceResponseExample(),
  },
  {
    operation: 'GET /api/v1/usage',
    direction: 'response',
    status: 200,
    body: usageResponseExample(),
  },
  {
    operation: 'GET /api/v1/quota',
    direction: 'response',
    status: 200,
    body: quotaResponseExample(),
  },
  {
    operation: 'GET /api/v1/workspace-sizes',
    direction: 'response',
    status: 200,
    body: workspaceSizeListResponseExample(),
  },
  { schema: 'ErrorResponse', body: errorResponseExample() },
];
