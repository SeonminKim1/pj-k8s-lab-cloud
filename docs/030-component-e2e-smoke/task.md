# TASK: E2E 연기 테스트

## 실행 흐름
1. (순차) T1
2. (병렬) T2, T3
3. (순차) T4
4. (순차) T5

## 작업
- [ ] T1 [component-e2e-smoke] Playwright 설치·설정: `playwright.config.ts`, `e2e/preflight.ts`, npm 스크립트, `tsconfig.e2e.json`·vitest·ignore 파일, local overlay 집계 주기 15초. 클러스터를 끈 주소(`E2E_BASE_URL`)로 돌려 안내 문구로 실패하는지 확인 — 선행: 없음
- [ ] T2 [component-e2e-smoke] 겹침 판정 순수 함수 `layoutRules.ts` + vitest 테스트 — 선행: T1
- [ ] T3 [component-e2e-smoke] 연기 흐름: `support/account.ts`, `smoke.spec.ts`. `deploy/install.sh local` 뒤 통과, 중간 실패 때도 workspace가 남지 않는지 확인 — 선행: T1
- [ ] T4 [component-e2e-smoke] 겹침 검사: `layoutProbe.ts`, `layout.spec.ts`. 360px·1280px 통과, PR #42 이전 CSS로 실패하는지 확인 — 선행: T2, T3
- [ ] T5 [component-e2e-smoke] 문서 갱신: getting-started, deploy, `console/CLAUDE.md` 고유 모듈, `design-notes.md`(한눈에 보기 포함), roadmap — 선행: T4

## 변경: 2026-12-24 install.sh local이 새 이미지로 다시 띄우기
T3에서 `deploy/install.sh local`을 다시 돌려도 api·console Pod가 옛 이미지 그대로인 것을 발견했다(태그 `dev` 고정). E2E가 옛 화면을 검사하게 되므로 T4 전에 고친다.

- [ ] T6 [component-e2e-smoke] `install.sh local`이 apply 뒤 api·operator·console을 `rollout restart` — 선행: T3. T4보다 먼저
