import type { WorkspaceDetail } from '../types/workspace';

type NotebookTarget = Pick<
  WorkspaceDetail,
  'status' | 'desiredState' | 'url' | 'token'
>;

/** 열 수 없는 이유. `not_ready`는 잠시 뒤 다시 열면 되고, `invalid_url`은 서버 값이 계약과 다르다. */
export type NotebookUrlProblem = 'not_ready' | 'invalid_url';

const HTTP_URL = /^https?:\/\//;

type OpenableTarget = { url: string; token: string };

/** 판정 결과. 열 수 있으면 좁힌 `url`·`token`을 함께 준다. */
function inspect(
  detail: NotebookTarget,
): { problem: NotebookUrlProblem } | { problem: null; target: OpenableTarget } {
  if (detail.status !== 'running' || detail.desiredState !== 'running') {
    return { problem: 'not_ready' };
  }
  const { url, token } = detail;
  if (token === null) return { problem: 'not_ready' };
  // `javascript:` 같은 값으로 탭이 스크립트를 실행하지 않게 서버 값을 검사한다.
  if (url === null || !HTTP_URL.test(url)) return { problem: 'invalid_url' };
  return { problem: null, target: { url, token } };
}

/**
 * 상세로 노트북을 열 수 없는 이유(SPEC "열기 흐름"의 상세 결과 표). 열 수 있으면 null.
 * 상태 → 토큰 → URL 순서로 본다(토큰이 없으면 URL과 상관없이 준비 중이다).
 */
export function notebookUrlProblem(
  detail: NotebookTarget,
): NotebookUrlProblem | null {
  return inspect(detail).problem;
}

/** 노트북 접속 주소 `{url}lab?token={token}`. 열 수 없으면 null(이유는 `notebookUrlProblem`). */
export function buildNotebookUrl(detail: NotebookTarget): string | null {
  const result = inspect(detail);
  if (result.problem !== null) return null;
  const { url, token } = result.target;
  const base = url.endsWith('/') ? url : `${url}/`;
  return `${base}lab?token=${encodeURIComponent(token)}`;
}
