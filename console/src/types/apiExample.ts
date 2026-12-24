/**
 * 서버와 주고받는 본문의 예시 하나(docs/031-api-openapi-snapshot/spec.md "예시 모음").
 * operation은 스냅샷의 경로 키 그대로(`GET /api/v1/workspaces/{name}`). 에러 본문은 스키마 이름으로 가리킨다.
 * 예시 모음(`src/test/apiExamples.ts`)과 대조 검사기(`scripts/openapiContract.ts`)가 함께 쓴다.
 */
export type ApiExample =
  | { operation: string; direction: 'request'; body: unknown }
  | {
      operation: string;
      direction: 'response';
      status: number;
      /** 본문 없는 응답(204)은 생략한다. */
      body?: unknown;
    }
  | { schema: string; body: unknown };
