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

## spec과 달라진 점
- PLAN: `tsconfig.e2e.json`을 `tsconfig.json` references에 두지 않고 typecheck 스크립트에서 따로 검사한다(이미지 빌드에서 E2E 코드를 빼기 위해)

## 메모
- 없음
