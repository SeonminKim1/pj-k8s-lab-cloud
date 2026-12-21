const DEFAULT_PATH = '/';
const AUTH_PATHS = new Set(['/login', '/signup']);

function hasControlCharacter(value: string): boolean {
  return Array.from(value).some((char) => {
    const code = char.charCodeAt(0);
    return code < 0x20 || code === 0x7f;
  });
}

/**
 * 로그인 뒤 돌아갈 경로를 정한다. `from`은 `pathname + search` 문자열이다.
 * 콘솔 안의 경로만 받고(다른 사이트로 보내지 않는다), 없거나 로그인·가입 화면이면 `/`.
 */
export function resolveRedirect(from: unknown): string {
  if (typeof from !== 'string' || !from.startsWith('/')) return DEFAULT_PATH;
  // `//host`와 `/\host`는 브라우저가 다른 호스트로 읽는다. URL 파서는 탭·개행을 지우므로
  // 제어 문자가 섞인 값(`/<탭>/host`)도 거른다.
  if (from.startsWith('//') || from.startsWith('/\\')) return DEFAULT_PATH;
  if (hasControlCharacter(from)) return DEFAULT_PATH;
  const pathname = from.split(/[?#]/, 1)[0];
  if (AUTH_PATHS.has(pathname)) return DEFAULT_PATH;
  return from;
}
