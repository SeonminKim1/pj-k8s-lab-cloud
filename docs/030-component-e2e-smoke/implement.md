# IMPLEMENT: E2E 연기 테스트

## 진행 기록
- ▶ 1단계 T1 시작: Playwright 설치·설정, 시작 전 확인
- ✔ T1 완료: `@playwright/test` 1.66.1, `playwright.config.ts`, `e2e/preflight.ts`, `tsconfig.e2e.json`, vitest `include`, ignore 파일, local 집계 주기 15초. 닿지 않는 주소에서 안내 문구로 실패, 떠 있는 `k8s-lab-app`에서는 통과(임시 spec). lint·typecheck·test(1173)·build 통과

- ■ 1단계 완료. 다음: 2단계 T2(판정 함수), T3(연기 흐름)
- ▶ 2단계 T2 시작: 겹침 판정 순수 함수
- ✔ T2 완료: `e2e/support/layoutRules.ts`(겹침·포함·페이지 넘침·행 판정, 1px 허용, 빈 상자 제외)와 테스트 19개. lint·typecheck 통과

- ▶ T3 시작: 연기 흐름
- ✔ T3 완료: `e2e/support/account.ts`, `e2e/smoke.spec.ts`. `k8s-lab-app`에서 7단계 통과(30초). 5단계를 일부러 실패시키면 단계 이름(`5. 중지`)으로 실패하고 workspace가 남지 않음
  - 이미지 빌드가 `tsconfig.json`이 참조하는 `tsconfig.e2e.json`을 `.dockerignore`로 빼서 깨졌다. 참조를 빼고 `npm run typecheck`가 `tsc -p tsconfig.e2e.json`을 따로 돌린다
  - `install.sh local`을 다시 돌려도 api·console Pod가 옛 이미지 그대로였다(태그 `dev` 고정). 손으로 `rollout restart` 후 통과

- ✔ T6 완료: `deploy/install.sh` local 경로가 apply 뒤 api·operator·console을 `rollout restart`. 다시 돌린 로그에 세 deployment `restarted`, Pod 나이 8초, 연기 흐름 다시 통과(32초)
- ■ 2단계 완료. 다음: 3단계 T4(겹침 검사)
- ▶ 3단계 T4 시작: 겹침 검사
- ⏸ T4 중단: 검사가 실제 버그를 찾음. 360px 상세에서 `-` 없는 30자 이름 제목이 줄바꿈되지 않아 문서 폭 561px. 사용자 확인 후 `PageHeader.module.css` `.title`에 `min-width: 0`, `overflow-wrap: anywhere`(따로 fix 커밋)
- ✔ T4 완료: `e2e/support/layoutProbe.ts`, `e2e/layout.spec.ts`. 두 폭 × 목록·상세 통과
  - 측정기 버그: 머리 영역에서 버튼 안 글자를 그 버튼과 겹친다고 셌다. 버튼 안 글자는 빼고 버튼 상자로 잰다
  - 검사가 잡는지: `Table.module.css`를 PR #42 이전(`.sticky`)으로 되돌려 다시 배포하면 360px·1280px 목록에서 "글자가 이름 칸 밖으로 나간다"로 실패. 되돌린 뒤 `npm run e2e` 세 번 연속 통과(24~33초)
  - CSS를 되돌린 뒤 첫 실행에서 `toBeVisible` 실패가 한 번 있었다. 바로 다시 돌리면 재현되지 않았고 trace는 덮였다. 배포 직후 옛 Pod가 응답했을 가능성이 있다(메모)
- ■ 3단계 완료. 다음: 4단계 T5(문서)
- ▶ 4단계 T5 시작: 문서 갱신
- ✔ T5 완료: `docs/getting-started.md`(E2E 연기 테스트 절, CI 주석), `docs/deploy.md`(local 재시작·집계 주기·E2E), `console/CLAUDE.md`(고유 모듈 `e2e/`, PageHeader 줄바꿈), `docs/design-notes.md`(32.1, 32.2, 한눈에 보기), `docs/roadmap.md`

## 완료 체크리스트
- [x] SPEC 테스트 1의 7단계와 상한, 정리(중간 실패 때도 workspace 없음)
- [x] SPEC 테스트 2의 다섯 규칙, 두 폭 × 두 화면, 재기 전 확인
- [x] 검사가 잡는지: PR #42 이전 CSS에서 실패
- [x] 확인 명령: 콘솔 lint·format·typecheck·test·build, 백엔드 `test_deploy_manifests.py`
- [x] 바뀐 화면 CSS(`PageHeader`)의 360px·1280px 확인(E2E 캡처)

## spec과 달라진 점
- PLAN: `tsconfig.e2e.json`을 `tsconfig.json` references에 두지 않고 typecheck 스크립트에서 따로 검사한다(이미지 빌드에서 E2E 코드를 빼기 위해)

## 메모
- 배포 직후 E2E 첫 실행에서 원인을 모르는 `toBeVisible` 실패가 한 번 있었다(T4). 다시 나오면 trace를 남겨 본다

## 변경: 2026-12-24 리뷰 반영
`/code-review` 지적 6건(두 번 돌린 결과의 중복 제외)을 모두 반영했다.
- `createWorkspace`: 화면 문구가 아니라 생성 응답(`POST /api/v1/workspaces`)을 기다려 가른다. `tenant_not_ready`만 2초 뒤 다시 누르고, 그 밖의 에러는 code로 바로 실패한다. 같은 이름을 두 번 만들면 2.8초 만에 `만들기 실패: 400 workspace_name_duplicated`로 실패하고 정리됨을 확인했다. SPEC 2단계 문장도 맞췄다
- `readAccessToken`: JSON이 아닌 값이면 null(정리가 SyntaxError로 원래 실패를 가리지 않게)
- `defaultSize`: 토큰이 없으면 그 문장으로 실패, 크기 목록 응답 상태를 실패 메시지에
- `layoutProbe.ts` 제목 측정 주석을 지금 동작에 맞춤
- `docs/getting-started.md`: E2E 명령 블록을 루트에서 순서대로 따라 할 수 있게, 개발 서버 항목을 원래 자리로
- 다시 `npm run e2e` 두 번 통과(24~32초), lint·typecheck 통과
