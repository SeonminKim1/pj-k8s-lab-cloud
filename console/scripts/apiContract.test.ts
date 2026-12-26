import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { API_EXAMPLES } from '../src/test/apiExamples.ts';
import {
  checkErrorResponses,
  checkExample,
  exampleLabel,
} from './openapiContract.ts';

/*
 * 콘솔의 API 예시를 백엔드가 커밋한 계약(backend/openapi.json)과 대조한다(docs/031-api-openapi-snapshot/spec.md).
 * 백엔드 파일은 실행할 때만 읽는다. import하면 `console/`만 복사하는 이미지 빌드의 타입 검사가 깨진다.
 */

// 테스트 환경이 jsdom이라 `import.meta.url`이 file URL이 아니다. 위치는 `import.meta.dirname`으로 잡는다.
const SNAPSHOT = join(
  import.meta.dirname,
  '..',
  '..',
  'backend',
  'openapi.json',
);

function readSnapshot(): unknown {
  try {
    return JSON.parse(readFileSync(SNAPSHOT, 'utf-8'));
  } catch (error) {
    throw new Error(
      `${SNAPSHOT}를 읽지 못했다. backend/에서 \`uv run python -m scripts.export_openapi\`로 만든다`,
      { cause: error },
    );
  }
}

const document = readSnapshot();

/** SPEC "대상 operation" 표. 콘솔이 부르는 것 전부이고, 예시 모음과 정확히 같아야 한다. */
const TARGETS = [
  'POST /api/v1/auth/signup 요청',
  'POST /api/v1/auth/signup 201 응답',
  'POST /api/v1/auth/login 요청',
  'POST /api/v1/auth/login 200 응답',
  'POST /api/v1/auth/trial 200 응답',
  'GET /api/v1/users/me 200 응답',
  'GET /api/v1/workspaces 200 응답',
  'POST /api/v1/workspaces 요청',
  'POST /api/v1/workspaces 201 응답',
  'GET /api/v1/workspaces/{name} 200 응답',
  'DELETE /api/v1/workspaces/{name} 204 응답',
  'POST /api/v1/workspaces/{name}/stop 200 응답',
  'POST /api/v1/workspaces/{name}/start 200 응답',
  'GET /api/v1/usage 200 응답',
  'GET /api/v1/quota 200 응답',
  'GET /api/v1/workspace-sizes 200 응답',
  'ErrorResponse',
];

describe('콘솔 API 예시와 OpenAPI 스냅샷', () => {
  it('예시 모음이 대상 표와 정확히 같다(빠진 것도 남는 것도 없이)', () => {
    expect(API_EXAMPLES.map(exampleLabel).sort()).toEqual([...TARGETS].sort());
  });

  it.each(
    API_EXAMPLES.map((example) => [exampleLabel(example), example] as const),
  )('%s', (_, example) => {
    expect(checkExample(document, example)).toEqual([]);
  });

  it('모든 4xx·5xx 응답이 ErrorResponse다', () => {
    expect(checkErrorResponses(document)).toEqual([]);
  });
});
