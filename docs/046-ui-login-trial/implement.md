# IMPLEMENT: ui-login-trial

## 진행 기록
- ✔ T1 완료: `AUTH_RATE_LIMITED`, `trialLogin`(`parseLoginResult` 공유), `TRIAL_USER_ID`, 체험 로그인 API 예시와 대조 대상.
- ✔ T2 완료: `authFormReducer`의 `via`·`pendingVia`, `useAuthForm`의 `submitAlternate`, `useLoginForm`의 체험 로그인. 겹침 방지·취소·실패 뒤 다시 시도를 hook 테스트로 확인했다.
- ✔ T3 완료: 로그인 화면의 구분 줄·체험하기·안내, 계정 메뉴의 "체험 계정". 화면 테스트를 추가하고 스크린샷을 확인했다.
- ✔ T4 완료: getting-started 화면 표, console/CLAUDE.md, 로드맵(045와 함께 체크), design-notes 46.

## 직접 확인 (dev 서버 + 로컬 k3d API)
| 확인 | 결과 |
|---|---|
| 360·1280px 로그인 화면 | 구분 줄·체험하기·안내가 카드 안에 들어간다. 1280px에서 안내가 "1 / 개를"로 끊겨 `word-break: keep-all`로 고쳤다 |
| 체험하기 클릭 | 목록 화면으로 간다. 계정 메뉴 머리는 "체험 계정", 사이드바는 Workspace 0 / 1 |

## spec과 달라진 점
- 없음.

## 완료 체크리스트
- [x] prettier·tsc·lint 통과
- [x] `npm test` 1508개 통과
- [x] spec의 정상·에러 케이스를 hook·화면 테스트와 실제 화면으로 확인
- [x] 틀려진 문서를 고침: `docs/getting-started.md`, `console/CLAUDE.md`, `docs/roadmap.md`, `docs/design-notes.md`
- [x] task.md 체크리스트 모두 완료
