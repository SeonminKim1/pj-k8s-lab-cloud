# IMPLEMENT: ui-login

## 진행 기록
- ▶ 1단계 T1 시작 — 타입과 `ErrorCode` 항목을 먼저 정의해 이후 레이어가 기대는 모델을 고정한다.
- ✔ T1 완료 — `types/auth.ts`, `errors/AppError.ts`(항목 11개, `errorDetailFromCode`), `errors/AppError.test.ts`. 확인 명령 통과. `npm run format`이 `console/CLAUDE.md`의 제목 뒤 빈 줄을 맞췄다(내용 변경 없음).
- ▶ 2단계 T2 시작 — 세션 판정·입력 검증·리다이렉트 검사·라우터 state 좁히기·폼 reducer를 순수 함수로 만들어 hook 없이 규칙을 테스트한다.
- ✔ T2 완료 — `lib/` 5개 파일과 테스트 5개(전체 87개 통과).

## spec과 달라진 점
- PLAN과 다름: reducer의 `clearPassword`를 따로 두지 않고 `failed` 액션의 옵션으로 합쳤다. 로그인 실패는 늘 에러 표시와 비밀번호 비우기가 함께라 한 번에 전이한다. `edit`이 아니므로 폼 에러는 지워지지 않는다.
- PLAN에 없던 것: reducer 상태에 초점 요청 `focus { field, seq }`를 두었다. 같은 필드를 다시 요청해도 effect가 돌게 `seq`를 올린다. `redirect`는 `/\host`도 거른다(브라우저가 `//host`로 읽는다).

## 메모
