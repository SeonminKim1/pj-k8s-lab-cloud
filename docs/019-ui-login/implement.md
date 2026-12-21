# IMPLEMENT: ui-login

## 진행 기록
- ▶ 1단계 T1 시작 — 타입과 `ErrorCode` 항목을 먼저 정의해 이후 레이어가 기대는 모델을 고정한다.
- ✔ T1 완료 — `types/auth.ts`, `errors/AppError.ts`(항목 11개, `errorDetailFromCode`), `errors/AppError.test.ts`. 확인 명령 통과. `npm run format`이 `console/CLAUDE.md`의 제목 뒤 빈 줄을 맞췄다(내용 변경 없음).
- ▶ 2단계 T2 시작 — 세션 판정·입력 검증·리다이렉트 검사·라우터 state 좁히기·폼 reducer를 순수 함수로 만들어 hook 없이 규칙을 테스트한다.
- ✔ T2 완료 — `lib/` 5개 파일과 테스트 5개(전체 87개 통과). 리뷰 반영으로 `redirect`가 제어 문자가 섞인 경로도 거른다(89개).
- ▶ 3단계 T3 시작 — `fetch`와 `localStorage`를 감싸는 데이터 접근 계층을 만들어, 응답을 `ErrorCode`와 모델로 바꾸는 규칙을 한 곳에 둔다.
- ✔ T3 완료 — `data/apiClient.ts`(`requestJson`, `isAbortError`), `data/authRepository.ts`, `data/sessionRepository.ts`(`createSessionRepository` 팩토리), `vite.config.ts` 프록시. 테스트 3개(전체 132개 통과).

## spec과 달라진 점
- PLAN과 다름: reducer의 `clearPassword`를 따로 두지 않고 `failed` 액션의 옵션으로 합쳤다. 로그인 실패는 늘 에러 표시와 비밀번호 비우기가 함께라 한 번에 전이한다. `edit`이 아니므로 폼 에러는 지워지지 않는다.
- PLAN에 없던 것: reducer 상태에 초점 요청 `focus { field, seq }`를 두었다. 같은 필드를 다시 요청해도 effect가 돌게 `seq`를 올린다. `redirect`는 `/\host`도 거른다(브라우저가 `//host`로 읽는다).
- PLAN에 없던 것: `localStorage` 쓰기가 실패하면 메모리에 두면서 이전 로그인의 값을 지운다. 남겨 두면 새로고침 뒤 옛 세션으로 돌아간다. 저장소는 `createSessionRepository(getStorage)` 팩토리로 만들어 가짜 저장소로 테스트한다.

## 메모
