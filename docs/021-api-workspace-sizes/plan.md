# PLAN: api-workspace-sizes

경로는 `backend/` 기준이다.

## 변경 파일

### `src/schemas/`
| 파일 | 변경 |
|---|---|
| `workspace_size_response.py` (새 파일) | `WorkspaceSizeResponse`(`size: WorkspaceSize`, `cpu_millicores`·`memory_bytes`·`storage_bytes`·`price_per_hour: int`), `WorkspaceSizeListResponse`(`items`, `default_size: WorkspaceSize`), `/docs`용 `WORKSPACE_SIZE_LIST_EXAMPLE`. 필드 설명에 "단가는 지금 기준, 구간을 열 때 스냅샷", "디스크는 과금하지 않음"을 적는다 |

- 응답 모듈을 `workspace_response.py`와 나눈다. 라우터를 따로 두므로 스택 규칙(라우터 ↔ 요청·응답 모듈)대로 짝을 맞춘다.
- example은 상수에서 만들지 않고 값을 적는다. 문서용이라 값이 바뀌어도 모양만 맞으면 된다. 대신 테스트가 example이 응답 모델로 검증되는지 본다.

### `src/models/`, `src/repository/`
- 바꾸지 않는다. `SIZE_PRESETS`, `UNIT_PRICES`, `WorkspaceSize`를 그대로 읽는다.

### `src/services/`
| 파일 | 변경 |
|---|---|
| `workspace_size_service.py` (새 파일) | `WorkspaceSizeService(presets, prices, default_size)`와 `list_sizes() -> WorkspaceSizeListResponse`. SPEC "비즈니스 로직 단계" 1~3. 수량 바꾸기는 모듈 함수 `to_millicores(quantity)`·`to_bytes(quantity)`로 두고, 정수가 아니거나 0 이하면 `ValueError` |

- **상수를 생성자로 받는다**: 테스트가 가짜 프리셋(세 크기, 다른 값)을 넣어 "값을 바꾸면 코드 수정 없이 반영"(PRD 완료 기준)을 확인할 수 있다. 실제 값은 `dependencies.py`가 넣는다.
- 순서는 `WorkspaceSize`를 돌며 정한다(사전 순서에 기대지 않는다). `presets`나 `prices`에 없는 크기는 `KeyError`로 500이 된다. 세 목록의 키 일치는 기존 테스트(`test_workspace_models.py`, `test_usage_segment_models.py`)가 먼저 잡는다.
- `default_size`는 `CreateWorkspaceRequest.model_fields["size"].default`를 `dependencies.py`에서 읽어 넣는다. 다른 상수와 같이 테스트에서 바꿔 넣을 수 있게 하기 위해서다.
- `list_sizes`는 I/O가 없어 동기 함수다. 라우터는 `async def`로 두고 바로 부른다. 동기 `def` 라우터로 두면 FastAPI가 스레드 풀에 보내는데, 그럴 이유가 없다.

### `src/routers/`
| 파일 | 변경 |
|---|---|
| `workspace_size_router.py` (새 파일) | `APIRouter(prefix="/workspace-sizes", tags=["workspaces"], responses={**ERROR_401, **ERROR_500})`, `GET ""`. `description`에 SPEC 경로와 단가 스냅샷 안내 |

- 400은 나지 않으므로 `ERROR_400`을 붙이지 않는다(`/docs`에 실제 상태 코드만, 스택 규칙).
- 태그는 workspace 생성과 함께 보이게 `workspaces`로 둔다.

### `src/core/`, `src/main.py`
| 파일 | 변경 |
|---|---|
| `core/dependencies.py` | `get_workspace_size_service()`: 실제 상수와 생성 요청 기본값으로 서비스를 만든다 |
| `main.py` | `include_router(workspace_size_router.router, prefix="/api/v1")` |

- 새 `ErrorEnum`은 없다.

### 테스트
| 파일 | 변경 |
|---|---|
| `tests/test_workspace_size_service.py` | 실제 상수로 세 항목의 값·순서(SPEC 예와 같음)·`default_size`. 실제 `SIZE_PRESETS` 전부가 정수 기본 단위로 바뀌고 0보다 큼(SPEC "배포 전에 테스트가 막는다"). 가짜 상수(세 크기, 다른 값)로 응답이 따라옴. `to_millicores`·`to_bytes`의 정상(`500m`, `1`, `2`, `1Gi`, `512Mi`, `1.5Gi` — `Decimal('1610612736.0')`이라 정수 판정을 확인)과 거절(`0.5m`, `0`, `0.5`처럼 바이트가 정수가 아닌 값) |
| `tests/test_workspace_size_router.py` | 200과 본문 모양, 401(토큰 없음·잘못된 토큰), 모르는 쿼리를 무시, OpenAPI의 응답 코드가 200·401·500뿐, example이 응답 모델로 검증됨 |

- 세 목록의 키 일치 테스트는 이미 있어 새로 두지 않는다(`test_workspace_models.py:166`, `test_usage_segment_models.py:33`).
- 401 테스트는 `test_usage_router.py`의 방식(인증 서비스를 가짜로 바꿈)을 따른다.

### 문서
| 파일 | 변경 |
|---|---|
| `README.md` | API 표에 한 줄 |
| `backend/CLAUDE.md` | 고유 모듈에 `workspace_size_service.py` 한 줄: "크기를 더하면 `WorkspaceSize`·`SIZE_PRESETS`·`UNIT_PRICES` 셋에 함께(키 일치는 `test_workspace_models.py`·`test_usage_segment_models.py`)" |
| `docs/roadmap.md` | `api-workspace-sizes` 체크, "현재 상태" 표 |
| `docs/design-notes.md` | 핵심 설계 고민(값을 콘솔에 복사하지 않고 API로 연 것, 경로가 이름 자리와 겹치는 문제, 정수 기본 단위)과 "한눈에 보기" 한 줄 |

## 데이터 변경
- 없음. DB 스키마·CRD를 바꾸지 않는다.

## 외부 의존성
- 없음. `kubernetes.utils.parse_quantity`는 이미 쓰는 공식 클라이언트에 있다(`Decimal`을 돌려줌을 확인했다: `500m` → `0.500`, `1Gi` → `1073741824`).
- 쿠버네티스를 부르지 않으므로 RBAC 변경도 없다.

## 리스크 / 확인할 것
- **`parse_quantity`의 정밀도**: `Decimal`이라 `0.5 × 1000`이 정확히 500이다. `int()`로 바꾸기 전에 정수인지(`value == value.to_integral_value()`) 확인한다.
- **경로 충돌 없음 확인**: 라우터 테스트가 앱 전체 OpenAPI에 `/api/v1/workspace-sizes`가 있고 `/api/v1/workspaces/sizes`는 없는지 본다(이름 자리를 가로채는 경로가 생기지 않게).

## 변경: 2026-12-22 코드 리뷰 반영
- **기본 크기 상수**: `CreateWorkspaceRequest.model_fields["size"].default`를 읽던 것을 `models/workspace_models.py`의 `DEFAULT_WORKSPACE_SIZE` 하나로 바꿨다. 요청 모델과 `dependencies.py`가 함께 쓴다. 필드를 `default_factory`나 필수로 바꾸면 `.default`가 `PydanticUndefined`가 되어 이 API가 매번 500이 되기 때문이다.
- **example과 실제 응답 비교**: "example은 문서용이라 모양만 맞으면 된다"를 버렸다. 상수를 바꾸고 example을 두면 `/docs`에 옛 단가가 소리 없이 남는다. 서비스 테스트가 example과 실제 응답을 비교한다(`test_example_matches_real_response`). example을 상수에서 만들지는 않는다(schemas가 services의 변환을 불러야 한다).
- **무한대 거절**: `parse_quantity`가 `inf`를 `Decimal('Infinity')`로 받아 `int()`에서 OverflowError가 났다. `is_finite()` 검사를 먼저 해 ValueError로 맞췄다(거절 테스트에 `inf`·`Infinity`).
