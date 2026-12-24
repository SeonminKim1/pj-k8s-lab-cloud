# SPEC: api-openapi-snapshot

PRD: `docs/031-api-openapi-snapshot/prd.md`. 새 API는 없다. 기존 API 전체의 계약(OpenAPI)을 파일로 고정하고, 백엔드·콘솔 테스트를 그 파일에 묶는다.

- **Method & Path**: 해당 없음. 대상은 `/api/v1` 아래 모든 operation이다.
- **응답·에러 형태**: 바뀌지 않는다. 스냅샷은 지금의 `app.openapi()` 결과(422 제거 후)다.

## 스냅샷 파일
| 항목 | 값 |
|---|---|
| 위치 | `backend/openapi.json`. 계약의 주인이 백엔드라 그 폴더에 둔다 |
| 내용 | `app.openapi()`의 결과 그대로. 키 순서는 FastAPI가 만든 순서를 유지한다(정렬하면 `/docs` 순서와 달라 읽기 어렵다) |
| 형식 | UTF-8, 들여쓰기 2칸, 한글은 이스케이프하지 않는다, 끝에 줄바꿈 하나. diff로 리뷰할 수 있게 한다 |
| 만드는 명령 | `backend/`에서 `uv run python -m scripts.export_openapi`. 파일을 덮어쓴다 |
| 만들 때 필요한 것 | 없음. 앱을 import만 하고 lifespan(DB·클러스터·JWT 키)을 돌리지 않는다 |

## 스냅샷 테스트 (백엔드)
1. `app.openapi()`를 위 형식으로 문자열로 만든다.
2. `backend/openapi.json`의 내용과 글자 단위로 비교한다. 공백·순서 차이도 실패로 본다(파일은 명령으로만 만들므로 다르면 명령을 안 돌린 것이다).
3. 다르면 실패한다. 메시지에 다시 만드는 명령과 "콘솔 대조 테스트(`npm test`)도 돌릴 것"을 싣는다.

## 대조 테스트 (콘솔)

### 예시 모음
- 콘솔 테스트가 쓰는 **올바른** 서버 응답·요청 본문을 한 모듈(`src/test/apiExamples.ts`, 타입은 `src/types/apiExample.ts`)에 모은다. 항목마다 operation(메서드 + 스냅샷의 경로 키 그대로, 예: `GET /api/v1/workspaces/{name}`), 방향(요청/응답), 응답이면 상태 코드를 붙인다. 에러 본문 예시만 operation 없이 스키마 이름(`ErrorResponse`)을 붙인다.
- 예시는 스키마의 **모든** 필드를 채운다(선택 필드 포함). 빠진 선택 필드는 이름이 바뀌어도 대조가 잡지 못하기 때문이다.
- 데이터 계층 테스트(`src/data/*Repository.test.ts`, `apiClient.test.ts`)는 응답을 이 예시로 흉내 내고, 요청 본문이 있는 operation은 콘솔이 보낸 본문이 요청 예시와 같은지 단언한다. 그래서 콘솔이 읽는 필드는 응답 예시에 있고(없으면 응답 검증에서 실패), 콘솔이 보내는 필드는 요청 예시와 같다.
- E2E 겹침 검사(`e2e/layout.spec.ts`)의 가짜 목록 항목도 목록 응답 예시에서 만든다. E2E는 `npm test`에 들지 않으므로 이 부분은 `npm run typecheck`로만 확인된다.
- 응답 검증 실패를 보려고 일부러 망가뜨린 본문은 예시가 아니다. 예시를 복사해 고친 값으로 각 테스트 안에 둔다(대조 대상 아님, PRD 범위 제외).

### 대상 operation
콘솔이 부르는 것 전부다. 하나라도 예시가 없으면 대조 테스트가 실패한다.

| operation | 요청 본문 | 응답 |
|---|---|---|
| `POST /api/v1/auth/signup` | `SignupRequest` | 201 `UserResponse` |
| `POST /api/v1/auth/login` | `LoginRequest` | 200 `TokenResponse` |
| `GET /api/v1/users/me` | 없음 | 200 `UserResponse` |
| `GET /api/v1/workspaces` | 없음 | 200 `WorkspaceListResponse` |
| `POST /api/v1/workspaces` | `CreateWorkspaceRequest` | 201 `WorkspaceResponse` |
| `GET /api/v1/workspaces/{name}` | 없음 | 200 `WorkspaceDetailResponse` |
| `DELETE /api/v1/workspaces/{name}` | 없음 | 204 본문 없음 |
| `POST /api/v1/workspaces/{name}/stop`, `/start` | 없음 | 200 `WorkspaceResponse` |
| `GET /api/v1/usage` | 없음 | 200 `UsageResponse` |
| `GET /api/v1/quota` | 없음 | 200 `QuotaResponse` |
| `GET /api/v1/workspace-sizes` | 없음 | 200 `WorkspaceSizeListResponse` |
| 에러 본문 | | `components.schemas.ErrorResponse`에 직접 대조하는 예시 하나 |

- 예시 모음의 operation 집합은 이 표와 정확히 같아야 한다(빠진 것도 남는 것도 없이). 콘솔이 새 경로를 부르면 이 표와 예시를 함께 고친다. 스냅샷에 있지만 콘솔이 부르지 않는 operation은 대조하지 않는다.
- 에러 예시를 operation마다 두지 않는 대신, 스냅샷의 모든 4xx·5xx 응답이 `ErrorResponse`를 가리키는지 본다(콘솔 `apiClient`가 모든 에러를 한 모양으로 읽기 때문이다).

### 대조 규칙
예시 하나를 그 operation·상태 코드의 스키마(`$ref`를 따라간 것)와 비교한다. 아래 중 하나라도 어기면 실패다.

| 규칙 | 어기는 예 |
|---|---|
| operation이 스냅샷에 있다 | 경로 오타, 백엔드가 지운 경로 |
| 그 상태 코드가 그 operation의 응답에 있다 | 생성이 201인데 예시는 200 |
| 본문이 없는 응답(204)의 예시는 본문이 없다. 본문 스키마가 있으면 예시도 본문이 있다 | |
| 필수(`required`) 필드가 모두 있다 | 백엔드가 필수 필드를 더했는데 예시에 없음 |
| 스키마 `properties`에 없는 필드가 없다(스키마에 `additionalProperties`가 없어도 엄격하게 본다) | 백엔드가 필드 이름을 바꿈 |
| 타입이 맞다(`string`, `integer`, `number`, `boolean`, `array`, `object`, `null`) | 금액을 숫자로 둠 |
| `enum`·`const` 값 안에 있다 | 상태 `paused` |
| `anyOf`는 하나 이상과 맞는다(nullable 표현) | |
| `format`이 `date`이면 `YYYY-MM-DD`, `date-time`이면 ISO 8601 시각이다 | 사용량 날짜를 `2026/02/02`로 둠 |
| 스키마의 선택 필드도 모두 있다(위 "예시 모음") | 예시에서 `token_type`을 뺌 |

- `minLength`·`maxLength`·`pattern`·`minimum`도 스키마에 있으면 지킨다. 주석 키워드(`title`, `description`, `default`, `examples`, `example`)는 무시한다. `$ref` 옆에 붙은 주석 키워드도 무시한다.
- 지금 본문 스키마의 `format`은 `date` 하나다(`created_at`은 형식 없는 문자열). `date-time`은 백엔드가 쓰기 시작할 때를 위해 둔다. `pattern`은 지금 쿼리 파라미터에만 있다.
- 스키마에 처음 보는 키워드나 `format` 값이 나오면 무시하지 않고 실패한다. 백엔드가 새 제약을 더했는데 대조가 모르고 지나가지 않게 한다. 키워드는 스키마 노드에서만 보고, `properties` 안의 필드 이름은 키워드로 보지 않는다.
- 객체 규칙은 `type: object`가 없어도 `properties`·`required`가 있으면 본다. `required`에만 있고 `properties`에 없는 필드도 빠지면 실패다.
- `pattern`이 JS로 컴파일되지 않으면(Python 전용 문법 `\Z` 등) 예외로 멈추지 않고 "지원하지 않는 pattern"으로 실패한다.
- nullable 필드는 두 쪽을 모두 예시로 둔다(목록 응답에 실행 중 항목과 실패 항목: 사유 문자열, `url` null).
- 경로·쿼리 파라미터는 대조하지 않는다(PRD 범위 제외).
- `integer`는 `Number.isInteger`로 본다. JSON 파싱 뒤에는 `1.0`과 `1`을 구분할 수 없다.

### 실패 메시지
어느 예시(operation, 방향, 상태 코드)의 어느 위치(JSON 경로, 예: `items[0].created_at`)가 어떤 규칙을 어겼는지 쓴다. 예시 값 자체는 싣지 않아도 된다(테스트 값이라 비밀은 없다).

## 에러 케이스 (테스트 실패)
| 상황 | 결과 |
|---|---|
| 백엔드 스키마·경로·상태 코드를 바꾸고 스냅샷을 다시 만들지 않음 | 백엔드 `uv run pytest` 실패(다시 만드는 명령 안내) |
| 스냅샷을 다시 만들었는데 콘솔 예시와 어긋남 | 콘솔 `npm test` 실패(위치와 규칙) |
| 예시 모음의 operation이 대상 표와 다름 | 대조 테스트 실패(빠진 것·남는 것) |
| 스냅샷의 에러 응답이 `ErrorResponse`가 아닌 스키마를 가리킴 | 대조 테스트 실패 |
| 스냅샷 파일이 없거나 JSON이 깨짐 | 두 테스트 모두 실패(파일 경로 안내) |
| 콘솔만 체크아웃(이미지 빌드) | 빌드는 대조 테스트를 돌리지 않으므로 영향 없음. 타입 검사에도 백엔드 파일이 필요 없다 |

## 의존 리소스
- `backend/src/main.py`의 `app`, `backend/src/core/openapi.py`.
- 콘솔: `src/data/*Repository.test.ts`, `src/data/apiClient.test.ts`, `e2e/layout.spec.ts`(타입 검사만).
- CI: 기존 `backend`·`console` job이 그대로 돌린다(새 job 없음).
