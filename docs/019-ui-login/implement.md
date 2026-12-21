# IMPLEMENT: ui-login

## 진행 기록
- ▶ 1단계 T1 시작 — 타입과 `ErrorCode` 항목을 먼저 정의해 이후 레이어가 기대는 모델을 고정한다.
- ✔ T1 완료 — `types/auth.ts`, `errors/AppError.ts`(항목 11개, `errorDetailFromCode`), `errors/AppError.test.ts`. 확인 명령 통과. `npm run format`이 `console/CLAUDE.md`의 제목 뒤 빈 줄을 맞췄다(내용 변경 없음).
- ▶ 2단계 T2 시작 — 세션 판정·입력 검증·리다이렉트 검사·라우터 state 좁히기·폼 reducer를 순수 함수로 만들어 hook 없이 규칙을 테스트한다.
- ✔ T2 완료 — `lib/` 5개 파일과 테스트 5개(전체 87개 통과). 리뷰 반영으로 `redirect`가 제어 문자가 섞인 경로도 거른다(89개).
- ▶ 3단계 T3 시작 — `fetch`와 `localStorage`를 감싸는 데이터 접근 계층을 만들어, 응답을 `ErrorCode`와 모델로 바꾸는 규칙을 한 곳에 둔다.
- ✔ T3 완료 — `data/apiClient.ts`(`requestJson`, `isAbortError`), `data/authRepository.ts`, `data/sessionRepository.ts`(`createSessionRepository` 팩토리), `vite.config.ts` 프록시. 테스트 3개(전체 132개 통과). 리뷰 반영으로 사유를 넘긴 취소(`abort(reason)`)도 그대로 넘긴다(133개).
- ■ 3단계 완료 — 다음: 4단계(병렬) T4, T5 (세션 hook, 폼 hook)
- ▶ 4단계(병렬) T4 시작 — 세션 읽기·로그아웃·인증 실패 처리와 첫 화면의 내 정보 조회 hook. 다음 화면들이 이 hook을 그대로 쓴다.
- ✔ T4 완료 — `hooks/useSession.ts`, `hooks/useAuthFailure.ts`, `hooks/useCurrentUser.ts`(`useEffectEvent`로 경로가 바뀌어도 다시 요청하지 않음), 테스트 1개(전체 142개 통과). oxlint 경고 세 개(렌더 중 `Date.now`, effect 안 동기 setState, 테스트의 바깥 변수 재할당)를 고쳤다. 리뷰 반영: 렌더 중 `Date.now`는 의도라 `oxlint-disable-next-line react/purity`와 이유를 적었고, `useSession`이 `useLocation()`을 구독해 레이아웃 라우트도 경로 이동마다 세션을 다시 읽게 했다. StrictMode 테스트를 더했다(143개).
- ▶ 4단계(병렬) T5 시작 — 로그인·가입 폼 hook. 검증·연타 막기·취소·초점·들어올 때 받은 안내 처리를 공통 hook에 모은다.
- ✔ T5 완료 — `hooks/useAuthForm.ts`(공통), `hooks/useLoginForm.ts`, `hooks/useSignupForm.ts`, 테스트 도우미 `test/routerHarness.ts`, `errors/AppError.ts`에 `toErrorDetail`(첫 화면 hook과 함께 씀). 테스트 2개(전체 172개 통과). 리뷰 반영: 제출 때 최신 입력값을 `valuesRef`로 읽고(입력과 제출이 한 작업 안에서 일어나는 경우), 테스트 셋(그 경우, 자동 로그인 중 언마운트, AppError가 아닌 예외)을 더했다(175개). PLAN에 변경 섹션을 추가했다.
- ■ 4단계 완료 — 다음: 5단계 T6 (컴포넌트·화면)
- ▶ 5단계 T6 시작 — 표시 전용 컴포넌트 4개와 화면 3개를 만들어, hook이 넘긴 상태를 SPEC의 화면 상태대로 그린다.
- ✔ T6 완료 — `components/`(`AuthLayout`, `TextField`, `FormAlert`, `SubmitButton`과 CSS Module), `pages/`(`LoginPage`, `SignupPage`, `HomePage`), 화면 테스트 3개(전체 190개 통과). 첫 화면이 내 정보를 요청하게 되어 `App.test.tsx` 스모크 테스트가 저장소를 가짜로 두게 했다(T7에서 다시 쓴다). 리뷰 반영: 첫 화면 h1을 spec대로 "K8s Lab Console"로 맞추고(브랜드 줄은 숨김), 처리 중 Enter 테스트를 더했다.
- ■ 5단계 완료 — 다음: 6단계 T7 (라우트 연결과 브라우저 확인)
- ▶ 6단계 T7 시작 — `App.tsx`에 라우트와 접근 제한을 연결하고, 백엔드를 띄운 브라우저에서 SPEC의 흐름을 직접 확인한다.
- ✔ T7 완료 — `App.tsx`(`RequireAuth`·`RequireGuest`, 모르는 경로는 `/`), `App.test.tsx`(접근 제한, 원래 경로 복귀 통합), `index.html` 빈 아이콘(`/favicon.ico` 404 제거). 전체 196개 통과. 브라우저 확인은 아래 표.

## 브라우저 확인 (2026-12-21)
Chrome 확장을 쓸 수 없어 헤드리스 Chromium(playwright-core)으로 `npm run dev`와 실제 백엔드(`JWT_EXPIRE_MINUTES=1`, 로컬 PostgreSQL·k3d)를 확인했다. 확인 스크립트의 검사 25개가 모두 통과했고, 아래 표는 그것을 묶은 것이다.

| 항목 | 결과 |
|---|---|
| 로그인 전 `/` → `/login`(안내 없음), 로그인 상태로 `/login` → `/` | 통과 |
| 가입 콘솔 검증(빈 이메일 초점, 길이, 확인 다름) | 통과 |
| 가입 → 첫 화면에 이메일, 토큰 저장 형식(`expiresAt` ≈ 지금 + 60초) | 통과 |
| 새로고침 유지, 로그아웃(토큰 삭제, 뒤로가기로 못 돌아감) | 통과 |
| 틀린 비밀번호(문구, 비밀번호 비움, 초점) | 통과 |
| 중복 이메일(대소문자만 다름) → 문구와 로그인 링크 | 통과 |
| 망가진 토큰 → 401 → 세션 만료 안내, 토큰 삭제, 새로고침하면 안내 사라짐 | 통과 |
| 로컬 만료 토큰 → `/login`(안내 없음, 키 삭제) | 통과 |
| 요청 차단 → `NETWORK_ERROR`(입력 유지), 502 → `NETWORK_ERROR` | 통과 |
| 백엔드를 끄면 Vite 프록시가 502를 돌려준다 → `NETWORK_ERROR` | 통과 |
| 360px 가로 넘침 없음, 키보드만으로 로그인 | 통과 |
| `npm run preview`: SPA 경로, 프록시, 화면 | 통과 |
| 브라우저 콘솔 | 앱 경고·에러 없음. 일부러 낸 401·400·502·연결 끊김의 리소스 로그만 남는다 |

## spec과 달라진 점
- PLAN과 다름: reducer의 `clearPassword`를 따로 두지 않고 `failed` 액션의 옵션으로 합쳤다. 로그인 실패는 늘 에러 표시와 비밀번호 비우기가 함께라 한 번에 전이한다. `edit`이 아니므로 폼 에러는 지워지지 않는다.
- PLAN에 없던 것: reducer 상태에 초점 요청 `focus { field, seq }`를 두었다. 같은 필드를 다시 요청해도 effect가 돌게 `seq`를 올린다. `redirect`는 `/\host`도 거른다(브라우저가 `//host`로 읽는다).
- PLAN에 없던 것: `localStorage` 쓰기가 실패하면 메모리에 두면서 이전 로그인의 값을 지운다. 남겨 두면 새로고침 뒤 옛 세션으로 돌아간다. 저장소는 `createSessionRepository(getStorage)` 팩토리로 만들어 가짜 저장소로 테스트한다.
- PLAN에 없던 것: 두 폼 hook의 공통 흐름(연타·취소·초점·실패 처리)을 `hooks/useAuthForm.ts` 하나에 두었다. 가입 hook은 중복 이메일일 때의 `showLoginLink`를 더 돌려준다(page가 code를 비교하지 않게).

## 메모
