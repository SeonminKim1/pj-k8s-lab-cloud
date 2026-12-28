import { expect, test, type Page } from '@playwright/test';
import { workspaceResponseExample } from '../src/test/apiExamples.ts';
import { readAccessToken, signUp } from './support/account.ts';
import {
  measureDetailHeader,
  measurePageWidth,
  measureTableRows,
} from './support/layoutProbe.ts';
import {
  findEscapes,
  findOverlaps,
  findPageOverflow,
  findRowProblems,
} from './support/layoutRules.ts';

// 테스트 2: 겹침 검사(docs/030-component-e2e-smoke/spec.md). 목록 API 응답만 가로채 최대 길이 이름과
// 가장 긴 실패 사유를 띄우고, 360px·1280px에서 목록·상세의 요소가 겹치거나 넘치지 않는지 본다.

/** 이름 최대 길이(`backend/src/models/k8s_names.py` `WORKSPACE_NAME_MAX_LENGTH`). */
const NAME_MAX_LENGTH = 30;
// `-`가 있으면 그 자리에서 줄바꿈돼 검사가 약해지므로 한 덩어리로, 넓은 글자(w)로 채운다.
const FAILED_NAME = 'wfail'.padEnd(NAME_MAX_LENGTH, 'w');
const RUNNING_NAME = 'wrun'.padEnd(NAME_MAX_LENGTH, 'w');
// 사유 문구 중 가장 긴 것(`src/lib/workspaceStatus.ts` `FAILURE_MESSAGES`, 038 SPEC "의존 리소스").
// 짧은 사유(`FAILURE_SHORT_LABELS`)는 보이지 않고 상태 ⓘ의 이름에만 든다(052).
const FAILURE_REASON = 'quota_exceeded';
const FAILURE_TEXT =
  '동시 실행 한도를 넘었어요. 1분마다 다시 확인해서, 다른 workspace를 중지해 자리가 나면 자동으로 시작해요.';
const FAILURE_SHORT = '실행 한도 초과';
const TABLE_REGION = 'workspace 목록 표';
const PRICING_REGION = '인스턴스 유형별 요금 표';
const VIEWPORTS = [
  { width: 360, height: 800 },
  { width: 1280, height: 800 },
] as const;

/** 실제 크기 목록의 기본 크기(요금 문구가 실제 길이로 나오게). */
async function defaultSize(page: Page): Promise<string> {
  const token = await readAccessToken(page);
  if (token === null) throw new Error('가입 뒤 브라우저에 토큰이 없다');
  const response = await page.request.get('/api/v1/workspace-sizes', {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect(response.ok(), `크기 목록 응답 ${response.status()}`).toBe(true);
  const body = (await response.json()) as { default_size: string };
  return body.default_size;
}

/**
 * 목록 API(GET)만 가로채 두 항목을 낸다. 다른 메서드·경로는 실제 서버로 보낸다.
 * 항목은 계약과 대조한 목록 응답 예시(`src/test/apiExamples.ts`)에서 화면에 필요한 값만 바꿔 만든다.
 */
async function fakeWorkspaceList(page: Page, size: string): Promise<void> {
  const now = Date.now();
  const item = (
    name: string,
    status: string,
    reason: string | null,
    minutesAgo: number,
  ) => ({
    ...workspaceResponseExample(),
    name,
    size,
    status,
    reason,
    url: null,
    created_at: new Date(now - minutesAgo * 60_000).toISOString(),
  });
  await page.route('**/api/v1/workspaces', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    await route.fulfill({
      json: {
        items: [
          // 서버 순서(최신순)에서 실패가 뒤에 오게 해 상태 정렬이 순서를 바꾸는지 본다(040).
          item(RUNNING_NAME, 'running', null, 1),
          item(FAILED_NAME, 'failed', FAILURE_REASON, 2),
        ],
      },
    });
  });
}

test('360px·1280px에서 최대 길이 이름·실패 사유가 겹치지 않는다', async ({
  page,
}) => {
  await signUp(page);
  await fakeWorkspaceList(page, await defaultSize(page));

  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);

    await test.step(`${viewport.width}px 목록`, async () => {
      // 검색 조건을 걸어 조건 줄의 "N개 중 M개"·"조건 지우기"까지 넘침 검사에 넣는다(040).
      await page.goto('/?q=w');
      // 화면이 제대로 그려졌는지 먼저 본다(응답 모양이 틀려 에러 화면이면 잴 것이 없어 거짓으로 통과한다).
      const region = page.getByRole('region', { name: TABLE_REGION });
      await expect(region.locator('tbody tr')).toHaveCount(2);
      await expect(
        region.getByRole('button', {
          name: `${FAILED_NAME} 실패 사유: ${FAILURE_SHORT}`,
        }),
      ).toBeVisible();
      // 조건 줄 위 안내 띠(049). 넘침은 아래 페이지 폭 검사가 띠까지 잰다.
      await expect(page.getByRole('link', { name: '요금 보기' })).toBeVisible();

      // 행 검사는 풍선을 닫은 채로 한다(풍선은 행 안의 요소라 다음 행과 겹쳐 잡힌다, 038 SPEC).
      const problems = [
        ...findPageOverflow(await measurePageWidth(page)),
        ...(await measureTableRows(page, TABLE_REGION)).flatMap(
          findRowProblems,
        ),
      ];
      expect.soft(problems, `${viewport.width}px 목록`).toEqual([]);
    });

    await test.step(`${viewport.width}px 목록 상태 정렬`, async () => {
      const region = page.getByRole('region', { name: TABLE_REGION });
      const firstRow = region.locator('tbody tr').first();
      await expect(firstRow.getByRole('rowheader')).toHaveText(RUNNING_NAME);
      await region.getByRole('button', { name: '상태' }).click();
      await expect(firstRow.getByRole('rowheader')).toHaveText(FAILED_NAME);
      await expect(
        region.getByRole('columnheader', { name: '상태' }),
      ).toHaveAttribute('aria-sort', 'ascending');
      await expect(page).toHaveURL(/sort=status/);
    });

    await test.step(`${viewport.width}px 목록 실패 사유 풍선`, async () => {
      // 연 뒤에는 표를 다시 재지 않고 풍선 상자만 화면 안인지 본다.
      const tip = page.getByRole('button', {
        name: `${FAILED_NAME} 실패 사유: ${FAILURE_SHORT}`,
      });
      await tip.click();
      // 마우스로 누르면 올렸을 때의 잠깐 열림이 고정 열림으로 바뀌고, 고정 풍선은 문장을 채운 다음 틱에
      // 다시 그려 자리를 잡는다(052). 그 사이에는 상자가 없거나 옮겨 가므로, 고정 열림을 확인한 뒤
      // 50ms 사이 두 번 같은 상자가 잡힐 때까지 기다린다.
      await expect(tip).toHaveAttribute('aria-expanded', 'true');
      const bubble = page.getByText(FAILURE_TEXT);
      await expect(bubble).toBeVisible();
      let box: Awaited<ReturnType<typeof bubble.boundingBox>> = null;
      await expect
        .poll(async () => {
          const first = await bubble.boundingBox();
          await page.waitForTimeout(50);
          box = await bubble.boundingBox();
          return (
            first !== null && JSON.stringify(first) === JSON.stringify(box)
          );
        })
        .toBe(true);
      const problems = [
        ...findPageOverflow(await measurePageWidth(page)),
        ...(box === null
          ? ['실패 사유 풍선을 재지 못했다']
          : findEscapes({ label: '창', box: { x: 0, y: 0, ...viewport } }, [
              { label: '실패 사유 풍선', box },
            ])),
      ];
      expect.soft(problems, `${viewport.width}px 풍선`).toEqual([]);
      await page.keyboard.press('Escape');
      await expect(bubble).toBeHidden();
    });

    await test.step(`${viewport.width}px 상세`, async () => {
      await page.goto(`/workspaces/${FAILED_NAME}`);
      await expect(
        page.getByRole('heading', { level: 1, name: FAILED_NAME }),
      ).toBeVisible();
      await expect(page.getByText(FAILURE_TEXT)).toBeVisible();

      // 상세 실패 띠는 굵은 짧은 사유 + 문장이다(053).
      const header = await measureDetailHeader(
        page,
        `${FAILURE_SHORT} ${FAILURE_TEXT}`,
      );
      const problems = [
        ...findPageOverflow(await measurePageWidth(page)),
        ...findOverlaps([header.title, ...header.actions]),
        ...findEscapes(header.viewport, [header.title, ...header.actions]),
        ...(header.failure === null || header.failureParent === null
          ? ['실패 사유 문구를 찾지 못했다']
          : findEscapes(header.failureParent, [header.failure])),
      ];
      expect.soft(problems, `${viewport.width}px 상세`).toEqual([]);
    });

    await test.step(`${viewport.width}px 요금`, async () => {
      await page.goto('/pricing');
      const region = page.getByRole('region', { name: PRICING_REGION });
      // 실제 크기 목록으로 그린다(행이 없으면 잴 것이 없어 거짓으로 통과한다).
      await expect(region.locator('tbody tr').first()).toBeVisible();
      await expect(
        page.getByRole('heading', { level: 2, name: '과금 방식' }),
      ).toBeVisible();
      const problems = [
        ...findPageOverflow(await measurePageWidth(page)),
        ...(await measureTableRows(page, PRICING_REGION)).flatMap(
          findRowProblems,
        ),
      ];
      expect.soft(problems, `${viewport.width}px 요금`).toEqual([]);
    });
  }
});
