import { randomBytes } from 'node:crypto';
import { expect, type APIRequestContext, type Page } from '@playwright/test';

/** 콘솔의 토큰 보관 키(`src/data/sessionRepository.ts`의 `SESSION_STORAGE_KEY`). */
const SESSION_STORAGE_KEY = 'k8slab.auth.v1';

/**
 * 새 유저로 가입한다(SPEC 테스트 1의 1단계). 가입 폼은 가입 뒤 바로 로그인하고 목록 화면으로 보낸다.
 * 비밀번호는 출력에 찍지 않는다.
 */
export async function signUp(page: Page): Promise<void> {
  const email = `e2e-${Date.now()}-${randomBytes(3).toString('hex')}@example.com`;
  const password = randomBytes(12).toString('base64url');
  await page.goto('/signup');
  await page.getByLabel('이메일').fill(email);
  await page.getByLabel('비밀번호', { exact: true }).fill(password);
  await page.getByLabel('비밀번호 확인').fill(password);
  await page.getByRole('button', { name: '가입하기' }).click();
  await expect(
    page.getByRole('heading', { level: 1, name: 'Workspace', exact: true }),
  ).toBeVisible({ timeout: 15_000 });
}

/** 브라우저에 보관된 access token. 없으면(가입 전 실패) null. */
export async function readAccessToken(page: Page): Promise<string | null> {
  const raw = await page
    .evaluate((key) => window.localStorage.getItem(key), SESSION_STORAGE_KEY)
    .catch(() => null);
  if (raw === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const token = (parsed as Record<string, unknown>).accessToken;
  return typeof token === 'string' ? token : null;
}

/**
 * 테스트가 남긴 workspace를 지운다(성공·실패 모두 끝에 부른다). 이미 없으면(404) 넘어가고,
 * 토큰이 없으면(가입 전에 실패) 건너뛴다.
 */
export async function deleteWorkspaceIfLeft({
  page,
  request,
  name,
}: {
  page: Page;
  request: APIRequestContext;
  name: string;
}): Promise<void> {
  const token = await readAccessToken(page);
  if (token === null) return;
  const response = await request.delete(
    `/api/v1/workspaces/${encodeURIComponent(name)}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  if (!response.ok() && response.status() !== 404) {
    throw new Error(`workspace ${name} 정리 실패: ${response.status()}`);
  }
}
