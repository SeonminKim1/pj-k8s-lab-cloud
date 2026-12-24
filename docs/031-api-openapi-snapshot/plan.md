# PLAN: api-openapi-snapshot

## 변경 파일

### 백엔드 (`backend/`)
| 파일 | 변경 |
|---|---|
| `src/core/openapi.py` | `render_openapi(app) -> str` 추가. SPEC "스냅샷 파일" 형식(들여쓰기 2, `ensure_ascii=False`, 끝 줄바꿈)으로 문자열을 만든다. 스크립트와 테스트가 같은 함수를 써서 형식이 갈리지 않는다 |
| `scripts/export_openapi.py` (새) | `render_openapi(app)`을 `openapi.json`에 쓴다. `python -m scripts.export_openapi`로 돈다. 이미지에 넣지 않는다(`Dockerfile`은 `src/`만 복사) |
| `openapi.json` (새) | 위 명령으로 만든 스냅샷 |
| `tests/test_openapi_snapshot.py` (새) | 파일과 `render_openapi(app)`를 글자 단위로 비교. 실패 메시지에 명령과 `npm test` 안내 |
| `tests/test_openapi.py` | `render_openapi`의 형식(한글 그대로, 끝 줄바꿈 하나, 들여쓰기 2) 테스트 추가 |

### 콘솔 (`console/`)
| 파일 | 변경 |
|---|---|
| `scripts/openapiContract.ts` (새) | 대조 검사기. 순수 함수 `checkExample(document, example) -> 문제 목록`. SPEC "대조 규칙"을 그대로 옮긴다 |
| `scripts/openapiContract.test.ts` (새) | 검사기 단위 테스트. 규칙 표의 줄마다 통과·실패 예 하나씩, 작은 가짜 문서로 |
| `scripts/apiContract.test.ts` (새) | 진짜 대조. `import.meta.dirname` 기준 `../../backend/openapi.json`을 `node:fs`로 읽는다(jsdom 환경이라 `import.meta.url`은 file URL이 아니다). 예시 모음 전부를 검사하고, 예시의 operation 집합이 SPEC 대상 표와 정확히 같은지, 모든 4xx·5xx가 `ErrorResponse`를 가리키는지 본다 |
| `src/test/apiExamples.ts` (새) | 예시 모음. 항목마다 `{ operation: 'GET /api/v1/workspaces', direction: 'response', status: 200, body }`, 에러는 `{ schema: 'ErrorResponse', body }`. operation은 스냅샷 키 그대로다(콘솔 `path`의 `/api/v1`을 뺀 꼴로 바꾸는 것은 테스트에서). import 없는 순수 데이터 |
| `src/data/*Repository.test.ts`, `src/data/apiClient.test.ts` | 손으로 쓴 올바른 응답 본문을 예시 모음에서 가져오게 바꾼다. 요청 본문이 있는 operation(가입, 로그인, 만들기)은 보낸 `body`가 요청 예시와 같은지 단언한다. 망가뜨린 본문은 예시를 복사해 고친다. 기대값(좁힌 모델)은 그대로 둔다 |
| `e2e/layout.spec.ts` | 가짜 목록 항목을 목록 응답 예시에서 만든다(이름·상태·사유·크기만 덮어쓴다) |

## 설계 결정

### 대조 테스트의 위치: `console/scripts/`
- `src/`는 `tsconfig.app.json`(브라우저 타입, `node:fs` 없음)이 보고, 이미지 빌드의 `tsc -b`가 검사한다. `scripts/`는 `tsconfig.node.json`(node 타입)이고 vitest 대상이다. 이미 `scripts/noHardcodedColors.test.ts`가 같은 이유로 여기 있다.
- 백엔드 파일은 실행할 때 `node:fs`로 읽는다. import하지 않으므로 이미지 빌드(`console/`만 복사)의 타입 검사에 백엔드 파일이 필요 없다.
- 예시 모음은 `src/test/`에 둔다. `src/` 테스트와 `scripts/`·`e2e/`가 모두 import할 수 있고, 순수 데이터라 세 tsconfig 어디서도 타입 검사가 통과한다.

### 검사기: 직접 쓴다 (ajv 쓰지 않음)
| 후보 | 결과 |
|---|---|
| ajv(+ ajv-formats) | 버림. "스키마에 없는 필드는 실패"를 하려면 스키마를 고쳐 넣어야 하고, "처음 보는 키워드는 실패"는 OpenAPI 주석 키워드와 섞여 설정이 길어진다. devDependency 두 개가 는다 |
| 직접 쓴 검사기 | 고름. 지금 본문 스키마의 검증 키워드는 `type`, `properties`, `required`, `items`, `enum`, `const`, `anyOf`, `$ref`, `format`, `minimum`, `minLength`, `maxLength` 12개다(`pattern`은 파라미터에만 있지만 함께 지원). 100줄 안쪽이고, 규칙이 SPEC 표와 1:1이며 실패 위치를 JSON 경로로 쓰기 쉽다 |

- 형식(`format`)은 `date`·`date-time`만 안다. 그 밖의 형식은 "처음 보는 키워드"처럼 실패한다.
- 키워드는 스키마 노드에서만 본다. `properties` 맵의 키(필드 이름 `type` 등)는 키워드가 아니다. `$ref` 노드는 옆의 주석 키워드를 무시하고 대상 스키마로 간다.
- `pattern`은 JS 정규식으로 돌린다. 지금은 쿼리 파라미터(`month`)에만 있고 본문에는 없다.
- 파라미터(경로·쿼리)는 대조하지 않는다(SPEC 대상은 본문).

### 스냅샷 비교는 글자 단위
JSON을 파싱해 비교하면 손으로 고친 파일도 통과한다. 파일은 명령으로만 만들므로 글자 단위로 비교한다(SPEC "스냅샷 테스트").

## 데이터 변경
- 없음(DB·브라우저 저장소 변경 없음).
- 참고한 DB 규칙 파일: 없음.

## 외부 의존성
- 없음. 새 패키지 없음.

## 리스크 / 확인할 것
- FastAPI·Pydantic을 올리면 문서가 조금씩 바뀐다. 스냅샷을 다시 만들고 diff를 보면 된다(의도한 동작).
- 기존 데이터 계층 테스트의 기대값을 바꾸지 않는다. 본문을 예시로 바꾼 뒤 기대값이 달라지면 예시가 원래 본문과 다르다는 뜻이니, 예시를 원래 값으로 맞춘다.
- 완료 기준 실측: 응답 필드 하나(`WorkspaceResponse.created_at`)의 이름을 잠시 바꿔 두 테스트가 차례로 실패하는지 본다. 결과는 `implement.md`에 남기고 되돌린다.
