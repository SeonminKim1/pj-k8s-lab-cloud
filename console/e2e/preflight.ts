import { E2E_BASE_URL } from '../playwright.config.ts';

const HINT = '`deploy/install.sh local`을 먼저 실행하세요.';

/** 시작 전 확인: 콘솔이 200, 토큰 없는 목록 API가 401 JSON이어야 테스트를 돌린다(SPEC "시작 전 확인"). */
export default async function preflight(): Promise<void> {
  const consoleResponse = await reach('/');
  if (consoleResponse.status !== 200) {
    throw new Error(
      `콘솔(${E2E_BASE_URL})이 ${consoleResponse.status}로 답했습니다. ${HINT}`,
    );
  }
  const api = await reach('/api/v1/workspaces');
  const isJson = (api.headers.get('content-type') ?? '').includes(
    'application/json',
  );
  if (api.status !== 401 || !isJson) {
    throw new Error(
      `API가 401 JSON이 아니라 ${api.status}로 답했습니다. ${HINT}`,
    );
  }
}

async function reach(path: string): Promise<Response> {
  try {
    return await fetch(new URL(path, E2E_BASE_URL), {
      signal: AbortSignal.timeout(5000),
    });
  } catch {
    throw new Error(`${E2E_BASE_URL}에 닿지 않습니다. ${HINT}`);
  }
}
