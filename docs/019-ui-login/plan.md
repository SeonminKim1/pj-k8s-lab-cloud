# PLAN: ui-login

## 설계 결정
| 결정 | 근거 | 버린 대안 |
|---|---|---|
| **로그인 상태를 Context에 두지 않는다**. 화면을 열 때와 API를 부를 때마다 `sessionRepository.read(now)`로 읽는다 | SPEC이 만료를 "화면 열 때·API 부를 때" 확인하므로 저장소가 곧 기준이다. Provider와 저장소 두 곳의 값이 어긋날 일이 없다 | AuthContext: 이메일을 캐시할 수 있지만 저장소와 동기화 규칙이 하나 더 생긴다. 첫 화면은 이메일을 매번 `/users/me`로 받는다 |
| **라우트 접근 제한은 `App.tsx`의 레이아웃 라우트 두 개**(`RequireAuth`, `RequireGuest`)로 둔다 | 라우팅은 `App.tsx`의 역할이다. components는 흐름 hook을 부를 수 없고 pages는 화면 단위라 둘 다 맞지 않는다 | 화면마다 첫 줄에서 검사: 다음 화면들이 빠뜨리기 쉽다 |
| **인증 실패 처리는 hook `useAuthFailure` 하나**에 둔다. 인증 API를 부르는 hook은 catch에서 이것을 부른다 | 토큰 삭제와 `/login` 이동(`useNavigate`)은 React 쪽 일이라 `data/`에 둘 수 없다. 다음 화면들이 같은 hook을 쓴다(SPEC "다른 기능에 넘기는 규칙") | `apiClient`가 `window.location`으로 이동: 전체 새로고침이 일어나고 원래 경로·안내 state를 넘기기 어렵다 |
| **시각은 인자로 받는다**: lib 함수는 `now`(epoch ms)를 받고, `Date.now()`는 hook·data만 부른다 | lib을 순수하게 두고 만료 테스트에서 시각을 고정한다 | |
| **폼 상태는 `useReducer` 하나**(`lib/authFormReducer.ts`, 순수)로 전이를 모은다 | SPEC "폼 공통 동작"(에러 지우기, 처리 중 무시, 안내 사라짐)이 여러 동작에 걸친다. reducer로 두면 hook 없이 테스트한다. 로그인·가입이 같은 reducer를 쓴다 | 필드마다 `useState`: 전이 규칙이 흩어진다 |

## 변경 파일

### `src/types/`
| 파일 | 변경 |
|---|---|
| `auth.ts` (새) | `Session { accessToken, expiresAt }`, `LoginResult { accessToken, expiresIn }`, `CurrentUser { id, email }`, `Credentials { email, password }`, `AuthNotice`(`'session_expired' \| 'signup_login_failed'`), 로그인 화면 라우터 state 타입 `LoginLocationState { from?, notice?, email? }` |

### `src/errors/`
| 파일 | 변경 |
|---|---|
| `AppError.ts` | SPEC "새 `ErrorCode`" 11개 추가. `errorDetailFromCode(code: string): ErrorDetail`(서버 code → 항목, 모르면 `UNKNOWN_ERROR`. 콘솔 전용 code는 서버 응답으로 매핑하지 않는다) |

### `src/data/`
| 파일 | 변경 |
|---|---|
| `apiClient.ts` (새) | `requestJson({ method, path, body?, token?, signal })`. `fetch('/api/v1' + path)`, SPEC "응답 → 결과" 표대로 `AppError`를 던진다. 2xx 본문은 `unknown`으로 돌려주고(JSON으로 읽지 못하면 던지지 않고 `undefined`) 모양 검사는 호출한 repository가 한다. `AbortError`는 그대로 다시 던진다 |
| `authRepository.ts` (새) | `signup(credentials, signal)`(2xx면 본문 무시), `login(credentials, signal): LoginResult`(`access_token` 문자열, `expires_in` 양의 정수 검사), `getMe(token, signal): CurrentUser` |
| `sessionRepository.ts` (새) | `read(now): Session \| null`, `save(session)`, `clear()`. 키 `k8slab.auth.v1`. 메모리 값은 `setItem`이 실패했을 때만 두고(항상 캐시하면 다른 탭의 로그아웃이 반영되지 않는다), `read`는 메모리 값이 있으면 그것을 `isSessionValid`로 판정한다. 읽기 실패·만료면 지우고, `clear`는 메모리 값과 `localStorage`를 모두 지운다. 파싱·만료 판정은 `lib/session.ts` |

- 인증 API를 부를 때 토큰이 없으면 요청 전에 `AppError(AUTH_INVALID_TOKEN)`을 던지는 것은 `authRepository.getMe`가 아니라 hook이 `sessionRepository.read`로 확인한다. repository는 토큰을 인자로만 받는다(저장소끼리 서로 부르지 않는다).

### `src/lib/`
| 파일 | 변경 |
|---|---|
| `session.ts` (새) | `parseSession(raw: string \| null, now): Session \| null`(JSON·모양·만료), `isSessionValid(session, now): boolean`, `createSession(result, receivedAt): Session` |
| `authValidation.ts` (새) | `findLoginError(values)`, `findSignupError(values)`: 첫 번째 틀린 필드와 `ErrorDetail`, 없으면 null. 길이는 `Array.from(password).length`(코드 포인트) |
| `redirect.ts` (새) | `resolveRedirect(from: unknown): string`(SPEC "라우트"의 `from` 검사). `from`은 `pathname + search` 문자열이다 |
| `loginState.ts` (새) | `parseLoginState(state: unknown): LoginLocationState`. react-router의 location state는 `any`라 캐스팅하지 않고 `from`·`notice`·`email`을 하나씩 좁힌다 |
| `authFormReducer.ts` (새) | 폼 상태(`values`, `fieldError`, `formError`, `notice`, `submitting`)와 액션(`edit`, `submit`, `fieldInvalid`, `failed`, `clearPassword`)의 순수 reducer |

### `src/hooks/`
| 파일 | 변경 |
|---|---|
| `useSession.ts` (새) | `useSession(): { session, logout }`. 렌더할 때 `read(Date.now())`, `logout`은 `clear` 후 `/login`(replace, 안내 없음). `RequireAuth`·`RequireGuest`도 이것으로 읽는다(`App.tsx`가 data를 직접 부르지 않는다) |
| `useAuthFailure.ts` (새) | `handleAuthFailure(error): boolean`. `AUTH_INVALID_TOKEN`이면 `clear`, 현재 `pathname + search`를 `from`으로 `/login`(replace, `notice: 'session_expired'`), true |
| `useLoginForm.ts` (새) | reducer + 검증 + `login` + `save` + `resolveRedirect` 이동. 들어올 때 받은 state(`from`·안내·이메일 모두)를 `parseLoginState`로 좁혀 hook 상태로 옮긴 뒤 history state를 지운다 |
| `useSignupForm.ts` (새) | reducer + 검증 + `signup` → `login` → `save` → `/`. 로그인만 실패하면 `/login`(`notice: 'signup_login_failed'`, `email`) |

두 폼 hook의 공통 방식:
- **초점**: hook이 필드별 ref를 갖고 넘긴다. `focusField` 상태(콘솔 검증 실패의 첫 필드, 로그인 실패의 비밀번호)가 바뀌면 effect에서 `focus()`한다. page는 ref를 `TextField`에 넘기기만 한다.
- **연타**: 제출 함수 첫 줄에서 `submittingRef`로 요청 시작을 막는다. reducer의 `submit` 무시는 화면 상태용이다(낡은 closure 대비).
- **취소**: 제출마다 `AbortController`를 새로 만들고 언마운트 cleanup에서 abort한다. 취소된 결과(`AbortError`)는 상태에 반영하지 않는다. mounted 플래그는 effect setup에서 다시 true로 세운다(StrictMode가 마운트 직후 cleanup을 한 번 돈다).
- **저장과 이동**: 성공하면 `save`와 `navigate`를 await 없이 이어 부른다. 사이에 렌더가 끼어 `RequireGuest`가 먼저 `/`로 보내지 않게 한다.
| `useCurrentUser.ts` (새) | `getMe` 상태(`loading`/`ready`/`error`), `retry`, `logout`(`useSession`에서 받아 넘긴다). 토큰 없음·401은 `useAuthFailure` |

### `src/components/`
| 파일 | 변경 |
|---|---|
| `AuthLayout.tsx`, `AuthLayout.module.css` (새) | 가운데 한 열 카드(최대 폭 고정, 360px에서 여백), 제목 |
| `TextField.tsx`, `TextField.module.css` (새) | label·input·필드 에러. `aria-invalid`, `aria-describedby`, `readOnly`, `autoComplete`, 초점을 옮길 `ref` |
| `FormAlert.tsx` (새) | `role="alert"` 문구(에러·안내 두 가지 모양), 선택적 링크 |
| `SubmitButton.tsx` (새) | `aria-disabled` 잠금과 처리 중 문구. 잠긴 동안 클릭은 폼 제출을 막는다 |

### `src/pages/`
| 파일 | 변경 |
|---|---|
| `LoginPage.tsx` (새) | `useLoginForm` + 컴포넌트 조립, "가입하기" 링크 |
| `SignupPage.tsx` (새) | `useSignupForm` + 조립, 중복 에러에 "로그인" 링크 |
| `HomePage.tsx` | 제목·이메일·로그아웃·에러·다시 시도. `useCurrentUser` 하나(로그아웃도 이 hook이 넘긴다. page는 hook 하나만 부른다) |

### `src/App.tsx`, `vite.config.ts`
| 파일 | 변경 |
|---|---|
| `App.tsx` | 라우트 표, `RequireAuth`(없으면 `<Navigate to="/login" replace state={{ from }} />`), `RequireGuest`(있으면 `/`), 그 밖은 `/` |
| `vite.config.ts` | `server.proxy['/api'] = 'http://localhost:8000'` |

### 테스트
| 파일 | 내용 |
|---|---|
| `lib/session.test.ts` | 없음·깨진 JSON·모양 다름·만료 경계(`expiresAt == now`)·정상, `isSessionValid`, `createSession` 계산 |
| `lib/authValidation.test.ts` | SPEC "입력 검증" 표의 행마다. 이모지 비밀번호 길이, 공백만인 이메일, 여러 필드 틀림의 순서 |
| `lib/redirect.test.ts` | 없음, 정상 경로+query, `//evil`, `https://…`, `/login`·`/signup`, 문자열 아님 |
| `lib/loginState.test.ts` | null·문자열·객체, 모르는 `notice`, `email`이 문자열 아님 |
| `lib/authFormReducer.test.ts` | 에러 지우기(직접 고침 vs `clearPassword`), 처리 중 제출 무시, 제출 때 안내 사라짐 |
| `errors/AppError.test.ts` | `errorDetailFromCode`: 서버 code 5개, 모르는 code, 콘솔 전용 code |
| `data/apiClient.test.ts` | `fetch` 가짜로 SPEC "응답 → 결과" 표의 행마다, Bearer 헤더, `AbortError` 전달, 2xx 본문이 JSON이 아니면 `undefined` |
| `data/authRepository.test.ts` | `expires_in` 0·음수·소수·문자열이면 `UNKNOWN_ERROR`, 가입 2xx 본문 무시 |
| `data/sessionRepository.test.ts` | 저장·읽기·지우기, `setItem`이 던질 때 메모리 대체(만료 판정, `clear`가 둘 다 지움), 정상 저장 때는 메모리에 두지 않음 |
| `hooks/useLoginForm.test.ts`, `hooks/useSignupForm.test.ts`, `hooks/useCurrentUser.test.ts` | `renderHook` + 라우터 래퍼, repository `vi.mock`. 각 SPEC 에러 케이스 표의 행마다, 연타, 언마운트 뒤 결과 무시, 자동 로그인 실패 이동, 초점 필드. 로그인: `from`을 받고 들어옴 → history state 지움 → 성공 → `from`으로 replace, 받은 안내가 제출하면 사라짐. 첫 화면: 토큰 없음·만료면 요청 없이 `/login`(`session_expired`) |
| `pages/LoginPage.test.tsx`, `pages/SignupPage.test.tsx`, `pages/HomePage.test.tsx` | 사용자 관점: 라벨로 입력, 제출, 에러 문구·초점, 링크 |
| `App.test.tsx` | 라우트 접근 제한: 토큰 없음 → `/login`, 토큰 있음 → `/login`에서 `/`, 모르는 경로 → `/`. 경로는 render 전에 `window.history.pushState`로 정하고 `authRepository`는 `vi.mock`(실제 fetch 없음). 기존 스모크 테스트는 바꾼다 |

### 문서
- `README.md` 콘솔 절: 화면 표(경로, 설명), 개발 서버가 `/api`를 `localhost:8000`으로 넘긴다는 한 줄.
- `console/CLAUDE.md` 고유 모듈: `apiClient`·`sessionRepository`·`useAuthFailure`·`App.tsx` 접근 제한(다음 화면이 쓰는 것).
- `docs/roadmap.md`(`ui-login` 체크, 현재 상태), `docs/design-notes.md`와 "한눈에 보기"(토큰 보관 선택과 대가, Context 없이 저장소를 기준으로 둔 것).

## 데이터 변경
- `localStorage` 키 `k8slab.auth.v1`(새): `{"accessToken": string, "expiresAt": number}`. 이미 저장된 데이터가 없는 첫 형식이다. 형식을 바꾸면 키 버전을 올리고 옛 값은 읽지 않는다(다시 로그인).

## 외부 의존성
- 백엔드 API 3개(`/auth/signup`, `/auth/login`, `/users/me`). 바꾸지 않는다.
- 새 패키지 없음. `fetch`, react-router의 `Navigate`·`useNavigate`·`useLocation`을 쓴다.

## 리스크 / 확인할 것
- **StrictMode의 effect 두 번 실행**: 개발 모드에서 `useCurrentUser`가 요청을 두 번 보내고 첫 번째를 취소한다. 취소된 결과를 버리는지 브라우저 Network 탭에서 확인한다.
- **history state 지우기**: `navigate(pathname, { replace: true, state: null })`이 다시 렌더를 일으켜 안내가 사라지지 않게, 화면 상태로 먼저 옮긴 뒤 지운다(hook 테스트로 확인).
- **react-router 8.5.3**: 설치본 타입에서 `Navigate`·`Outlet`·`useLocation`·`useNavigate`와 `NavigateOptions`의 `replace`·`state`를 확인했다(리뷰). location state 타입이 `any`라 `parseLoginState`로 좁힌다.

## 변경: 2026-12-21 구현 중 달라진 점 (T2~T5)
| 항목 | 위 계획 | 구현 |
|---|---|---|
| reducer 액션 | `clearPassword`를 따로 둔다 | `failed` 액션의 `clearPassword` 옵션. 로그인 실패는 에러 표시와 비밀번호 비우기가 늘 함께다 |
| 초점 | 폼 hook의 `focusField` 상태 | reducer 상태 `focus { field, seq }`. 같은 필드도 다시 초점을 준다 |
| 폼 hook 공통 흐름 | 두 hook에 각각 | `hooks/useAuthForm.ts` 하나(연타, 취소, 초점, 실패 처리). 두 hook은 요청과 성공 처리만 넘긴다 |
| 취소된 결과 버리기 | mounted 플래그 | 제출마다 만든 `AbortController`의 `signal.aborted`로 판정한다. 플래그는 두지 않는다 |
| 제출할 때 입력값 | 렌더의 `values` | `valuesRef`(고치기·비밀번호 비우기 때 함께 갱신). 입력과 제출이 한 작업 안에서 일어나도(자동완성 확장 등) 최신 값으로 검증한다 |
| 가입 중복 링크 | page가 판단 | 가입 hook이 `showLoginLink`를 돌려준다 |
| `toErrorDetail` | 없음 | `errors/AppError.ts`. 첫 화면 hook과 폼 hook이 함께 쓴다 |
| `useSession` | `read(Date.now())` | 같다. `useLocation()`을 명시적으로 구독해 레이아웃 라우트도 경로 이동마다 다시 읽는다. 렌더 중 `Date.now`는 `oxlint-disable-next-line react/purity`와 이유를 적었다 |
