# TASK: ui-login

## 실행 흐름
1. (순차) T1
2. (순차) T2
3. (순차) T3
4. (병렬) T4, T5
5. (순차) T6
6. (순차) T7
7. (순차) T8

- 스택 기본 순서(data → 에러 → lib)와 달리 lib을 data보다 먼저 한다. `sessionRepository`가 `lib/session.ts`를 쓰기 때문이다.
- 병렬 묶음은 서로의 코드를 쓰지 않는다는 뜻이다. 진행은 하나씩 한다(작업 확인).
- 작업마다 끝나면 `console/`에서 `npm run lint`, `npm run format`, `npm run typecheck`, `npm test`, `npm run build`가 통과해야 한다.
- 이슈 트래커가 설정돼 있지 않아 이슈는 만들지 않는다.

## 작업
- [x] T1 [ui-login] types·에러 항목: `types/auth.ts`(`Session`, `LoginResult`, `CurrentUser`, `Credentials`, `AuthNotice`, `LoginLocationState`), `errors/AppError.ts`(SPEC "새 `ErrorCode`" 11개, `errorDetailFromCode`). 테스트 `errors/AppError.test.ts`(서버 code 5개와 `unknown_error`, 모르는 code, 콘솔 전용 code는 `UNKNOWN_ERROR`) — 선행: 없음
- [x] T2 [ui-login] lib 순수 로직: `session.ts`(`parseSession`, `isSessionValid`, `createSession`), `authValidation.ts`(`findLoginError`, `findSignupError`), `redirect.ts`(`resolveRedirect`), `loginState.ts`(`parseLoginState`), `authFormReducer.ts`. 테스트는 PLAN "테스트" 표의 lib 행 다섯 개(만료 경계 `expiresAt == now`, 이모지 비밀번호 길이, `//evil`·외부 URL·`/login`, 모르는 `notice`, 직접 고침과 `clearPassword`의 에러 지우기 차이, 처리 중 제출 무시) — 선행: T1
- [x] T3 [ui-login] data 접근: `apiClient.ts`(`requestJson`, SPEC "응답 → 결과" 표, 502·503·504 → `NETWORK_ERROR`), `authRepository.ts`(`signup`·`login`·`getMe`, `expires_in` 검사, 가입 2xx 본문 무시), `sessionRepository.ts`(키 `k8slab.auth.v1`, `setItem` 실패 때만 메모리 대체), `vite.config.ts` 프록시. 테스트는 가짜 `fetch`·`localStorage`로 PLAN "테스트" 표의 data 행 세 개 — 선행: T1, T2
- [x] T4 [ui-login] 세션 hook: `useSession.ts`, `useAuthFailure.ts`(`pathname + search`를 `from`으로, `session_expired`), `useCurrentUser.ts`(`loading`/`ready`/`error`, `retry`, `logout`, StrictMode 두 번 실행에서 취소 결과 무시). 테스트 `useCurrentUser.test.ts`(`renderHook` + `MemoryRouter`, repository `vi.mock`): 정상, 401 → 토큰 지움·`/login`(`from`, 안내), 토큰 없음·만료면 요청 없이 `/login`(`from`, 세션 만료 안내. 라우트 가드와 달리 안내가 붙는다), 네트워크·500 → 에러와 다시 시도, 언마운트 뒤 결과 무시, 로그아웃 → `/login`(안내 없음) — 선행: T3
- [x] T5 [ui-login] 폼 hook: `useLoginForm.ts`, `useSignupForm.ts`(reducer, 콘솔 검증, 필드 ref와 `focusField`, `submittingRef`, 제출마다 `AbortController`, 들어올 때 받은 state를 옮기고 history state 지우기, `save`·`navigate` 연속 호출). 테스트: SPEC 로그인·가입 에러 케이스 표의 행마다, 연타 한 번만 요청, 로그인 실패 시 비밀번호 비우고 초점, `from`으로 복귀(지운 뒤에도), 받은 안내가 제출 때 사라짐, 가입 → 로그인 → `/`, 자동 로그인 실패 → `/login`(`signup_login_failed`, 이메일, 비밀번호 없음), 언마운트 뒤 결과 무시 — 선행: T3
- [x] T6 [ui-login] components·pages: `components/`(`AuthLayout`, `TextField`, `FormAlert`, `SubmitButton`과 CSS Module), `pages/`(`LoginPage`, `SignupPage`, `HomePage`). 테스트: page 세 개(라벨로 입력·제출, 에러 문구, 초점, 링크. hook은 `vi.mock`) — 선행: T4, T5
- [x] T7 [ui-login] 라우트 연결과 브라우저 확인: `App.tsx`(라우트 표, `RequireAuth`·`RequireGuest`, 그 밖은 `/`). 테스트 `App.test.tsx`(토큰 없음 → `/login`, 토큰 있음 → `/login`에서 `/`, 모르는 경로 → `/`, `authRepository` `vi.mock`). 브라우저 확인(`npm run dev` + 백엔드): 가입 → 첫 화면, 새로고침 유지, 로그아웃, 틀린 비밀번호, 중복 이메일, 백엔드를 끈 상태의 네트워크 오류, 토큰을 손으로 망가뜨린 뒤 401 → 로그인 화면 안내, 360px·키보드만으로 조작, 콘솔 에러 없음, `npm run preview` — 선행: T6
- [x] T8 [ui-login] 문서: `README.md` 콘솔 절(화면 표, 개발 프록시 한 줄), `console/CLAUDE.md` 고유 모듈(`apiClient`, `sessionRepository`, `useAuthFailure`, `App.tsx` 접근 제한), `docs/design-notes.md`와 "한눈에 보기"(토큰 보관 선택과 대가, Context 없이 저장소를 기준으로 둔 것), `docs/roadmap.md`(`ui-login` 체크, 현재 상태), `implement.md` 완료 체크리스트 — 선행: T7
