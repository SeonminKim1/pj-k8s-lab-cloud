import { defineConfig, devices } from '@playwright/test';

/** E2E 대상. 기본은 `deploy/install.sh local`로 띄운 k8s-lab-app의 콘솔이다(로컬 전용, 가입한 유저가 남는다). */
export const E2E_BASE_URL =
  process.env.E2E_BASE_URL ?? 'http://k8slab.127.0.0.1.sslip.io:8081';

// E2E 연기 테스트 설정(docs/030-component-e2e-smoke/spec.md). `npm run e2e`로 손으로 돌린다. CI·`npm test`에는 넣지 않는다.
export default defineConfig({
  testDir: './e2e',
  // vitest의 `*.test.ts`(판정 함수 테스트)와 나눈다.
  testMatch: '**/*.spec.ts',
  globalSetup: './e2e/preflight.ts',
  // 단계 상한의 합(525초)에 정리 시간을 더한다. 단계마다 따로 상한이 있어 이것에 먼저 닿지 않는다.
  timeout: 10 * 60 * 1000,
  // 우연히 통과하는 것을 숨기지 않는다.
  retries: 0,
  workers: 1,
  fullyParallel: false,
  forbidOnly: true,
  reporter: [['list']],
  use: {
    baseURL: E2E_BASE_URL,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
