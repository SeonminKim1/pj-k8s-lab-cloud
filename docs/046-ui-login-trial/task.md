# TASK: ui-login-trial

## 실행 흐름
1. (순차) T1
2. (순차) T2
3. (순차) T3
4. (순차) T4

## 작업
- [x] T1 [ui-login-trial] 데이터와 에러: `AUTH_RATE_LIMITED`, `trialLogin`(`parseLoginResult` 공유), `TRIAL_USER_ID`, API 예시와 `TARGETS` + 테스트 — 선행: 없음
- [x] T2 [ui-login-trial] 폼 흐름의 대안 동작: `authFormReducer`의 `via`·`pendingVia`, `useAuthForm`의 `submitAlternate`, `useLoginForm`의 체험 로그인 + 테스트 — 선행: T1
- [x] T3 [ui-login-trial] 화면: `LoginPage`의 구분 줄·체험하기·안내, `AppTopBar`의 "체험 계정" + 화면 테스트, 360·1280px 스크린샷 — 선행: T2
- [x] T4 [ui-login-trial] 문서: `docs/getting-started.md` 화면 표, `console/CLAUDE.md` `useAuthForm`·`AppTopBar` 행, 로드맵(같은 PR의 045와 함께 체크), `docs/design-notes.md` — 선행: T3

- 위험한 작업(마이그레이션·권한·돈·동시성·외부 쓰기)에 해당하는 것이 없어 작업 리뷰는 하지 않는다. 겹침 방지는 T2 테스트로 확인한다.
