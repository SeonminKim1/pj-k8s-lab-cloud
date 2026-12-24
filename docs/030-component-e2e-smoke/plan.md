# PLAN: E2E 연기 테스트

## 변경 파일
테스트 코드는 콘솔 앱(`src/`)과 나눠 `console/e2e/`에 둔다. 앱 레이어(Page → Hook → Lib / Data)는 바꾸지 않는다.

| 파일 | 내용 |
|---|---|
| `console/playwright.config.ts` | `testDir: e2e`, `testMatch: *.spec.ts`(vitest의 `*.test.ts`와 나눔), `baseURL`은 `E2E_BASE_URL` 또는 `http://k8slab.127.0.0.1.sslip.io:8081`, Chromium 하나, `workers: 1`, `retries: 0`, `trace`·`screenshot` 실패 때만, 테스트 상한 10분(단계 상한 합 525초 + 정리), `globalSetup` |
| `console/e2e/preflight.ts` | 시작 전 확인. 콘솔 `/`가 200이고 `GET /api/v1/workspaces`(토큰 없음)가 401 JSON이면 통과, 아니면 SPEC 문구로 실패 |
| `console/e2e/support/account.ts` | 가입(새 이메일·랜덤 비밀번호, 폼으로), 브라우저 `localStorage`(`k8slab.auth.v1`)에서 토큰 읽기, 남은 workspace 지우기(삭제 API, 404는 넘김) |
| `console/e2e/support/layoutRules.ts` | 순수 함수: 상자 겹침·포함 판정(1px 허용), 이웃한 칸 쌍과 칸 밖 내용 찾기. 브라우저 API를 쓰지 않는다 |
| `console/e2e/support/layoutRules.test.ts` | 위 판정의 vitest 테스트(경계 1px, 붙어 있음, 포함·넘침) |
| `console/e2e/support/layoutProbe.ts` | 페이지에서 상자를 재 오는 부분(`page.evaluate`: 칸·버튼·배지 상자, 텍스트 노드 `Range` 상자, 문서 `scrollWidth`). 판정은 `layoutRules`에 넘긴다 |
| `console/e2e/smoke.spec.ts` | 테스트 1(SPEC 표의 7단계, 단계마다 `test.step`과 상한). `afterEach`에서 workspace 지우기 |
| `console/e2e/layout.spec.ts` | 테스트 2. `page.route('**/api/v1/workspaces')`의 GET만 가로채 두 항목을 낸다(다른 메서드·경로는 `route.fallback()`). 폭 두 개 × 화면 두 개 |
| `console/package.json` | devDependency `@playwright/test`, 스크립트 `e2e`(`playwright test`) |
| `console/vite.config.ts` | vitest `include`에 `e2e/**/*.test.ts` |
| `console/tsconfig.e2e.json`(새 파일)·`console/tsconfig.json` | `playwright.config.ts`와 `e2e/`용 설정. `page.evaluate` 콜백이 `document`·`Range`를 쓰므로 `lib`에 DOM을 넣는다(`tsconfig.node.json`은 DOM이 없다). `tsconfig.json`의 references에 더한다 |
| `console/.gitignore`·`.prettierignore`·`.oxlintrc.json` | `test-results`, `playwright-report` |
| `console/.dockerignore` | `e2e`, `playwright.config.ts`, 결과 폴더(이미지 빌드의 `tsc -b`가 테스트 코드를 보지 않게) |
| `deploy/app/overlays/local/operator.env` | `OPERATOR_BILLING_INTERVAL_S=15`(이유를 주석 한 줄로) |
| 문서 | `docs/getting-started.md`(테스트 절에 E2E 실행법), `docs/deploy.md`(로컬 확인 절에 `npm run e2e`와 집계 주기), `console/CLAUDE.md` 고유 모듈(`e2e/`, 화면 문구를 바꾸면 함께 고칠 곳), `docs/design-notes.md`, `docs/roadmap.md` |

## 데이터 변경
- 스택 연결 값의 데이터 변경 항목: 없음. `localStorage` 키 `k8slab.auth.v1`을 읽기만 한다.
- 참고한 DB 규칙 파일: 없음.

## 외부 의존성
- 새 패키지: `@playwright/test` 1.66(devDependency). 브라우저는 `npx playwright install chromium`으로 따로 받는다(npm 설치는 브라우저를 받지 않는다).
- 이미지 빌드(`npm ci`)에도 패키지는 깔리지만 쓰지 않는다. `.dockerignore`로 테스트 코드는 빠진다.

## 설계 결정
| 결정 | 이유 | 버린 대안 |
|---|---|---|
| 화면 요소는 role·보이는 글자로 찾는다(`getByRole`, `getByLabel`) | 콘솔 컴포넌트 테스트와 같은 기준. `data-testid`를 앱에 더하지 않는다 | 테스트 전용 속성 |
| 판정은 순수 함수로 나눠 vitest로 확인 | 검사기가 틀리면 E2E가 거짓으로 통과한다. 클러스터 없이 빠르게 확인할 수 있다 | 판정을 `page.evaluate` 안에 두기 |
| 글자 넘침은 텍스트 노드 `Range`로 잰다 | `overflow: visible`에서 글자가 넘쳐도 요소 상자는 그대로다. PR #42 버그가 이 경우 | 요소 `scrollWidth` 비교(인라인 요소에서 0) |
| 목록 API 응답 전체를 바꾼다 | 실제 목록과 섞으면 행 수가 실행마다 달라진다. 상세 화면도 목록 폴링에서 상태를 고르므로 이것 하나로 충분하다 | 실제 응답에 항목 덧붙이기 |
| 집계 주기는 local overlay만 15초 | prod 부하는 그대로. 주기 제약(0보다 큼)만 있다 | 테스트가 5분 기다리기 |

## 리스크 / 확인할 것
- 겹침 검사가 실제로 잡는지: PR #42 이전 `Table.module.css`(`.table .sticky` → `.sticky`)로 바꿔 `deploy/install.sh local`로 이미지를 다시 넣고, `kubectl --context k3d-k8s-lab-app -n k8slab-system rollout restart deploy/console` 후 rollout을 기다린다(태그가 `dev`로 같아 apply만으로는 Pod가 바뀌지 않는다). 실패하는지 본 뒤 되돌리고 같은 순서로 다시 올린다.
- 노트북 새 탭: 콘솔은 빈 탭(`about:blank`)을 먼저 열고 상세 응답 뒤 주소를 넣는다. `context.waitForEvent('page')`로 받은 뒤 로드 완료가 아니라 JupyterLab 화면 요소(`#jp-main-dock-panel` 등)를 기다린다. 실제 요소는 구현 때 확인한다. URL(토큰 포함)은 출력하지 않는다.
- 사용량 다시 읽기는 `page.reload()`로 한다(화면의 다시 시도 버튼은 실패 상태에서만 보인다).
- 화면 문구가 바뀌면 E2E가 깨진다. `console/CLAUDE.md`에 함께 고칠 곳으로 적는다.
