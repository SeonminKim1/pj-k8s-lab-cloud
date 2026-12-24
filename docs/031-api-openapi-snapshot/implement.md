# IMPLEMENT: api-openapi-snapshot

## 진행 기록
- ▶ 1단계 (병렬) T1, T2 시작. 백엔드 스냅샷과 콘솔 검사기는 서로 기대지 않는다. 하나씩 진행한다.
- ✔ T1 완료. `render_openapi`, `scripts/export_openapi.py`, `openapi.json`(1,863줄), 형식·스냅샷 테스트. 빈 환경(`env -i`)에서도 스크립트가 돈다. `uv run pytest` 1,082개 통과.
- ✔ T2 완료. `console/scripts/openapiContract.ts`(검사기 `checkExample`·`checkErrorResponses`)와 규칙별 테스트 19개. 검사기에서 추가 필드 검사와 모르는 키워드 검사를 잠시 끄면 해당 테스트 2개가 실패하는 것을 확인했다. `erasableSyntaxOnly` 때문에 생성자 매개변수 프로퍼티 대신 필드를 쓴다. `npm test` 1,211개 통과, typecheck·build 통과.
- ■ 1단계 완료. 다음은 2단계 T3(예시 모음과 실제 대조).
- ▶ 2단계 (순차) T3 시작. 예시 모음을 만들고 기존 테스트를 그것에 묶는다.
- ✔ T3 완료. `src/test/apiExamples.ts`(예시 16개), `scripts/apiContract.test.ts`(18개). 데이터 계층 테스트 4개 파일과 `apiClient.test.ts`, `e2e/layout.spec.ts`가 예시를 쓴다. 가입·로그인·만들기는 보낸 본문이 요청 예시와 같은지 단언한다. 기대값은 바꾸지 않았다(`getMe`의 유저 ID만 예시 값으로). `console/`만 복사한 곳에서 `npm run build`가 통과했다. `npm test` 1,229개 통과.
  - 완료 기준 실측: `WorkspaceResponse.created_at`을 `created_time`으로 바꾸면 먼저 스냅샷 테스트가 다시 만드는 명령을 안내하며 실패했다. 스냅샷을 다시 만들면 콘솔 대조 테스트 5개(목록·생성·상세·중지·시작)가 `$.items[0]: 필수 필드 created_time가 없다`, `스키마에 없는 필드 created_at`로 실패했다. 실측 뒤 되돌렸다.
- ✔ T4 완료. 루트 `CLAUDE.md`(스냅샷 규칙 한 줄), `backend/CLAUDE.md`·`console/CLAUDE.md` 고유 모듈, `docs/getting-started.md`("API 계약 스냅샷" 절, CI 표), `docs/design-notes.md` 33.1과 한눈에 보기, roadmap.
- ■ 3단계 완료. 모든 작업 끝.

## spec과 달라진 점
- 없음

## 완료 체크리스트
- [x] 백엔드 `uv run ruff check .`, `uv run ruff format .`, 콘솔 `npm run lint`, `npm run format` 통과
- [x] 레이어 규칙 준수(백엔드 로직은 `src/core/openapi.py`, 스크립트는 얇게)
- [x] 완료 기준 실측(응답 필드 이름을 바꾸면 스냅샷 테스트 → 콘솔 대조 테스트 순서로 실패)
- [x] 백엔드 `uv run pytest`, 콘솔 `npm run typecheck`, `npm test`, `npm run build` 통과
- [x] 스택의 추가 완료 항목(`/redoc` example은 바뀌지 않음. 화면 변경이 없어 preview·360px·브라우저 콘솔·화면 점검은 해당 없음)
- [x] 이번 변경으로 틀려진 문서를 고침 (고친 문서: 루트·backend·console `CLAUDE.md`, `docs/getting-started.md`, `docs/design-notes.md`, `docs/roadmap.md`. README API 표·화면 표와 아키텍처 그림은 바뀐 것 없음)
- [x] task.md 체크리스트 모두 완료

## 메모
- 검사기는 PLAN에서 100줄 안쪽으로 봤지만 Prettier 서식과 주석을 포함해 311줄이 됐다. 규칙은 SPEC 표 그대로다.
- `ApiExample` 타입은 검사기(`scripts/openapiContract.ts`)에 두고, 예시 모음이 `import type`으로 쓴다(PLAN의 "import 없는 순수 데이터"에서 타입 import 하나만 예외. 사용자 확인).
- 가입·생성·중지·시작 응답은 콘솔이 본문을 읽지 않는다(`readBody: false`). 이 예시들은 상태 코드와 응답 모양만 계약에 묶는다.
- 이슈 트래커가 설정돼 있지 않아 이슈를 만들지 않았다.
