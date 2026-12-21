# console/CLAUDE.md

`console/`(웹 콘솔)에만 해당하는 내용을 둔다. 프로젝트 개요·서비스 요구사항은 루트 `CLAUDE.md`, 어느 React 프로젝트에도 맞는 규칙은 아래 스택 파일에 있다.

스택 규칙: @../.claude/stacks/react.md

- 스택 파일의 경로·명령은 이 폴더 기준이다(`src/` = `console/src/`, 확인 명령은 `console/`에서 실행).
- 기능 문서는 루트 `docs/NNN-<feature-name>/`에 둔다.
- 스택: React + TypeScript(Vite) + react-router, 스타일링 CSS Modules, 배포 미정. API 계약은 백엔드 OpenAPI(`/openapi.json`)를 따른다.

## 콘솔 공통 규칙

- **토큰 보관**: access token과 만료 시각(받은 시각 + `expires_in`)을 `localStorage`에 둔다. 만료가 지난 토큰은 API를 부르기 전에 버린다. XSS가 나면 토큰이 읽히는 대가를 받아들이므로, HTML을 직접 넣는 코드(`dangerouslySetInnerHTML`)와 외부 스크립트를 쓰지 않는다.
- **인증 실패**: 어느 API든 401 `auth_invalid_token`이면 토큰을 지우고 로그인 화면으로 보낸다. 로그인 실패 401(`user_invalid_credentials`)은 해당하지 않는다.
- **화면은 서버 결과를 기준으로 그린다**: 쓰기 요청(중지·시작·삭제·생성) 뒤 예상 상태를 미리 그리지 않는다. 응답이 오면 서버에서 다시 읽어 보인다. 처리 중에는 같은 대상의 버튼을 끈다. 상태는 operator가 비동기로 바꾸므로 미리 그린 값은 곧 틀린다.
- **API 출처**: 콘솔과 API는 같은 출처다. 개발은 Vite 프록시로 `/api`를 백엔드에 넘기고, 배포는 같은 호스트에서 경로로 나눈다. 백엔드에 CORS를 두지 않는다.

## 고유 모듈

(경로 + 역할 한 줄 + 함께 고쳐야 하는 곳. 기능을 구현하며 채운다)

| 경로                                       | 역할                                                                                                                                                                                             | 함께 고칠 곳                                                                       |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| `src/data/apiClient.ts`                    | 같은 출처 `/api/v1` JSON 호출. 응답을 `ErrorCode`로 바꾼다(502·503·504와 응답 없음은 `NETWORK_ERROR`). 취소는 그대로 넘긴다. 2xx 자체가 결과인 요청은 `readBody: false`(본문을 읽다 끊겨도 성공) | 서버 에러 code를 더하면 `errors/AppError.ts`의 `ErrorCode`와 `SERVER_ERRORS` 둘 다 |
| `src/data/sessionRepository.ts`            | 토큰 보관(`localStorage` 키 `k8slab.auth.v1`, 쓰기 실패 때만 메모리)                                                                                                                             | 형식을 바꾸면 키 버전을 올린다. 파싱·만료는 `lib/session.ts`                       |
| `src/hooks/useAuthFailure.ts`              | 401 `auth_invalid_token`이면 토큰을 지우고 원래 경로·세션 만료 안내와 함께 `/login`으로                                                                                                          | 인증 API를 부르는 hook은 catch에서 먼저 부른다(`useCurrentUser` 참고)              |
| `src/hooks/useSession.ts`                  | 렌더마다 저장소에서 세션을 읽는다(Context 없음). location을 구독해 경로 이동마다 다시 읽는다                                                                                                     |                                                                                    |
| `src/App.tsx` `RequireAuth`·`RequireGuest` | 로그인 필요 화면과 로그인 전 화면의 접근 제한                                                                                                                                                    | 새 화면은 `RequireAuth` 아래에 `<Route>`로 둔다                                    |
| `src/hooks/useAuthForm.ts`                 | 폼 제출 흐름(연타는 ref로, 취소는 `signal.aborted`로, 초점, 실패 처리)의 예시. 지금은 가입·로그인 전용                                                                                           | 다른 폼이 같은 흐름이 필요하면 일반화를 먼저 검토한다                              |
| `src/lib/redirect.ts`                      | 로그인 뒤 돌아갈 경로 검사(열린 리다이렉트 방지)                                                                                                                                                 |                                                                                    |
