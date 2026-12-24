import { expect, test, type Locator, type Page } from '@playwright/test';
import { deleteWorkspaceIfLeft, signUp } from './support/account.ts';

// 테스트 1: 연기 흐름(docs/030-component-e2e-smoke/spec.md). 단계마다 상한이 있고, 넘으면 그 단계 이름으로 실패한다.

const TENANT_NOT_READY_TEXT = '계정을 준비하고 있어요';

const workspaceName = `e2e-${Date.now().toString(36)}`;

/** 목록 표에서 그 이름의 행. */
function row(page: Page, name: string): Locator {
  return page
    .getByRole('region', { name: 'workspace 목록 표' })
    .locator(`tr[data-row-name="${name}"]`);
}

/** 만들기 대화상자에서 만든다. 계정이 아직 준비 중이면 2초 뒤 다시 누른다(SPEC 2단계). */
async function createWorkspace(page: Page, name: string): Promise<void> {
  await page
    .getByRole('button', { name: '만들기', exact: true })
    .first()
    .click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('이름').fill(name);
  await expect(async () => {
    if (await dialog.isVisible()) {
      await dialog.getByRole('button', { name: '만들기', exact: true }).click();
      await expect(dialog.getByText(TENANT_NOT_READY_TEXT)).toBeHidden({
        timeout: 2_000,
      });
    }
    await expect(row(page, name)).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000, intervals: [2_000] });
}

test.afterEach(async ({ page, request }) => {
  await deleteWorkspaceIfLeft({ page, request, name: workspaceName });
});

test('가입 → 만들기 → 실행 → 열기 → 중지 → 사용량 → 삭제', async ({
  page,
  context,
}) => {
  await test.step('1. 가입', async () => {
    await signUp(page);
  });

  await test.step('2. 만들기', async () => {
    await createWorkspace(page, workspaceName);
  });

  await test.step('3. 실행', async () => {
    await expect(row(page, workspaceName).getByText('실행 중')).toBeVisible({
      timeout: 180_000,
    });
  });

  await test.step('4. 열기', async () => {
    // 콘솔은 빈 탭을 먼저 열고 주소를 나중에 넣는다. 로드 완료가 아니라 JupyterLab 화면 요소로 본다.
    // 주소에 노트북 토큰이 있으므로 URL을 검사·출력하지 않는다.
    const [notebook] = await Promise.all([
      context.waitForEvent('page'),
      page
        .getByRole('button', { name: `${workspaceName} 열기, 새 탭` })
        .click(),
    ]);
    await expect(notebook.locator('#jp-main-dock-panel')).toBeVisible({
      timeout: 60_000,
    });
    await notebook.close();
  });

  await test.step('5. 중지', async () => {
    await page
      .getByRole('button', { name: `${workspaceName} 동작 더 보기` })
      .click();
    await page.getByRole('menuitem', { name: `${workspaceName} 중지` }).click();
    await expect(row(page, workspaceName).getByText('중지됨')).toBeVisible({
      timeout: 60_000,
    });
  });

  await test.step('6. 사용량', async () => {
    // 사용량 화면은 스스로 다시 읽지 않는다. 일 집계(local 15초)를 기다리며 5초마다 새로 고친다.
    await page.goto('/usage');
    const table = page.getByRole('region', { name: 'workspace별 합계' });
    await expect(async () => {
      await page.reload();
      await expect(
        table.getByRole('cell', { name: workspaceName }),
      ).toBeVisible({
        timeout: 2_000,
      });
    }).toPass({ timeout: 60_000, intervals: [5_000] });
  });

  await test.step('7. 삭제', async () => {
    await page.goto('/');
    await page
      .getByRole('button', { name: `${workspaceName} 동작 더 보기` })
      .click();
    await page.getByRole('menuitem', { name: `${workspaceName} 삭제` }).click();
    const dialog = page.getByRole('dialog');
    await dialog
      .getByLabel(`확인을 위해 ${workspaceName}을(를) 입력하세요`)
      .fill(workspaceName);
    await dialog.getByRole('button', { name: `${workspaceName} 삭제` }).click();
    await expect(row(page, workspaceName)).toBeHidden({ timeout: 120_000 });
  });
});
