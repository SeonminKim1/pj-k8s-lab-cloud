# PLAN: api-workspace-lifecycle

경로는 `backend/` 기준이다.

## 변경 파일

### `src/schemas/`
- 바꾸지 않는다. 응답은 `WorkspaceResponse`, 경로는 `WorkspaceNamePath`를 그대로 쓴다. 본문을 받지 않으므로 요청 모델도 없다.

### `src/models/`, `src/repository/`
- 바꾸지 않는다. `WorkspaceRepository.set_desired_state`(merge patch, 404 → `WorkspaceNotFound`, 정리 중인 CR도 바뀜)가 이미 있다.

### `src/services/`
| 파일 | 변경 |
|---|---|
| `workspace_service.py` | `stop_workspace`·`start_workspace`(공개, 한 줄씩)와 공통 `_set_desired_state(owner, name, desired_state)`. SPEC "비즈니스 로직 단계" 1~5를 옮긴다. 1~2단계는 기존 `_find_active`를 쓴다 |

- 공개 메서드를 동작별로 두 개 둔다. 라우터가 `WorkspaceDesiredState`(models)를 알 필요가 없게 하기 위해서다.

### `src/routers/`
| 파일 | 변경 |
|---|---|
| `workspace_router.py` | `POST /{name}/stop`, `POST /{name}/start`. 200 응답 example(`WORKSPACE_RESPONSE_EXAMPLE`)과 `ERROR_404`만 붙인다(401·500은 라우터 수준). `description`에 SPEC 경로를 적는다 |

- 지금 `_ERRORS_DOC`이 `docs/010-api-workspace/spec.md`를 가리킨다. 두 엔드포인트는 `docs/012-api-workspace-lifecycle/spec.md`를 가리키게 따로 적는다.
- 응답 example은 기존 것을 그대로 쓴다(`desired_state=running`, `status=running`). 중지 응답용 example을 따로 만들지 않는다. 값이 아니라 모양을 보여 주는 용도라서다.

### `src/core/`, `src/main.py`
- 바꾸지 않는다. 새 `ErrorEnum`이 없고, 라우터는 이미 등록돼 있다. 서비스 조립(`get_workspace_service`)도 그대로다.

### 테스트
| 파일 | 변경 |
|---|---|
| `tests/fakes.py` | `FakeWorkspaceRepository.set_desired_state`: `calls`에 기록, 없으면 `WorkspaceNotFound`, 있으면 `spec.desiredState`를 바꾸고 값이 다를 때만 `generation`을 올린다. 경합 흉내용 `next_set_result`(돌려줄 CR을 한 번 바꿈, 정리 중 CR이나 `WorkspaceNotFound`) |
| `tests/test_workspace_service.py` | 중지·시작 정상(`desired_state` 바뀜, `status`는 그대로), 멱등(`set_desired_state` 호출 없음), `failed` 중지, 404 세 가지(없음·정리 중·잘못된 이름, 잘못된 이름은 `get`도 안 부름), 조회 뒤 사라짐·삭제 시작 → 404 |
| `tests/test_workspace_router.py` | 두 경로의 200과 본문, 401(토큰 없음), 404 본문, 본문을 보내도 200, OpenAPI에 두 경로가 있고 응답 코드가 200·401·404·500뿐 |
| `tests/k8s/test_workspace_api.py` | `test_stop_and_start`: API 서비스 계정 권한의 `WorkspaceService`로 생성 → `Running` 대기 → 파일 쓰기(exec, `NOTEBOOK_WORK_DIR`) → 중지 → `Stopped`·Pod 없음·PVC `uid` 같음 → 중지 반복에 `generation` 그대로 → 시작 → `Running`·파일 있음 |

- OpenAPI 확인은 기존 엔드포인트처럼 `test_workspace_router.py`에 `test_stop_openapi`·`test_start_openapi`로 둔다.
- exec는 관리자 클라이언트(`api_client`)로 `kubernetes.stream.stream`을 쓴다. 테스트 도구일 뿐이고 API·operator 권한과 상관없다.

### 문서
| 파일 | 변경 |
|---|---|
| `README.md` | API 표에 두 줄 |
| `backend/CLAUDE.md` | `workspace_service.py` 항목에 "중지·시작은 조회 → 같은 값이면 쓰지 않음 → `set_desired_state` → 정리 중이면 404" 한 줄 |
| `docs/roadmap.md` | `api-workspace-lifecycle` 체크, "현재 상태" 표 |
| `docs/design-notes.md` | 핵심 설계 고민(동작 경로 vs PATCH, 멱등 기준을 `desired_state`로 둔 것, last write wins)과 "한눈에 보기" 한 줄 |

## 데이터 변경
- 없음. CRD·DB 스키마를 바꾸지 않는다.

## 외부 의존성
- 없음. 새 패키지가 없고, API 서비스 계정의 `workspaces` `patch` 권한은 이미 있고 `tests/k8s/test_rbac.py`가 확인한다.

## 리스크 / 확인할 것
- **클러스터 테스트 시간**: Pod가 두 번 `Running`이 되어야 한다(이미지는 `install.sh`가 미리 받는다). `test_workspace_api.py`에 `RUNNING_TIMEOUT_S`(180)·`DESIRED_STATE_TIMEOUT_S`(10)를 `test_operator_workspace.py`와 같은 값으로 따로 둔다. 다른 클러스터 테스트 모듈도 시간 상수를 모듈마다 두고, 테스트 모듈끼리 import하지 않는다.
- **중지 뒤 Pod 없음**: `Stopped`는 replicas 0 apply 성공으로 정해지고 Pod 종료를 기다리지 않는다(`component-operator-workspace` SPEC). 테스트는 `Stopped`를 본 뒤 Pod가 사라질 때까지 따로 기다린다.
- **exec와 PSA**: 유저 네임스페이스는 `restricted`다. exec는 Pod 생성이 아니라 PSA 대상이 아니다. 파일은 비루트 사용자가 쓸 수 있는 `NOTEBOOK_WORK_DIR`(PVC 마운트)에 쓴다.

## 변경: 2026-12-18 T2 테스트 이름
- OpenAPI 테스트는 `test_stop_openapi`·`test_start_openapi` 두 개가 아니라 동작을 parametrize한 `test_stop_start_openapi` 하나로 했다. 확인 범위는 같다.
- `backend/CLAUDE.md`의 `error_response.py` 항목("404를 붙이는 엔드포인트")도 고친다(T2 리뷰).

## 변경: 2026-12-18 코드 리뷰 — 같은 값도 쓴다
- `workspace_service._set_desired_state`의 "같은 값이면 쓰지 않음" 분기를 없앤다(겹친 중지·시작에서 나중 요청이 사라짐).
- 테스트: `test_stop_start_idempotent`는 쓰되 generation 그대로, `test_stop_after_concurrent_start` 추가. 클러스터 테스트 주석 수정.
- 문서: spec 비즈니스 로직 단계·동시 요청·테스트 범위, `backend/CLAUDE.md` 한 줄, `docs/design-notes.md` 12.2와 "한눈에 보기".
