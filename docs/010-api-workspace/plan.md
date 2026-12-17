# PLAN: api-workspace

경로는 `backend/` 기준이다.

## 변경 파일

### `src/schemas/`
| 파일 | 변경 |
|---|---|
| `workspace_request.py` (새) | `CreateWorkspaceRequest`(`name: WorkspaceName` → `type: Literal[WorkspaceType.NOTEBOOK]` → `size: WorkspaceSize = small`), 이름 경로 타입 `WorkspaceNamePath`(제약 없음), 목록 쿼리 타입 `ListWorkspacesStatusQuery`, `/docs` example |
| `workspace_response.py` (새) | 응답 enum `WorkspaceStatusValue`(`WorkspacePhase` 소문자 + `deleting`)·`DesiredStateValue`(`WorkspaceDesiredState` 소문자). 둘 다 `StrEnum` 함수형 API로 값 목록에서 만든다. `response_status(workspace)`(SPEC "상태 계산"의 유일한 구현), `WorkspaceResponse.from_workspace`, `WorkspaceListResponse`, example |
| `error_response.py` | `ERROR_404` example을 `workspace_not_found`로 |
| `job_request.py`, `job_response.py` | 삭제 |

- 상태 계산은 응답 표현이라 `schemas/`에 둔다. 서비스가 `status` 필터에 같은 함수를 쓴다(job 서비스도 응답 스키마를 import했다).

### `src/models/`
| 파일 | 변경 |
|---|---|
| `job_models.py` | 삭제 |
| `k8s_names.py` | job 이름 규칙(`JOB_NAME_*`, `is_job_name`, `validate_job_name`, `JobName`) 삭제 |

### `src/repository/`
| 파일 | 변경 |
|---|---|
| `workspace_repository.py` | `NamespaceTerminating` 예외 추가. `create`의 403 메시지에 `being terminated`가 있으면 바꾼다 |
| `job_repository.py` | 삭제 |

### `src/services/`
| 파일 | 변경 |
|---|---|
| `workspace_service.py` (새) | `WorkspaceService(workspaces, tenants)`: `create`, `list_workspaces`, `get_workspace`, `delete_workspace`. SPEC 단계와 예외 변환표를 그대로 옮긴다. 시계는 쓰지 않는다(시각은 쿠버네티스가 정한다) |
| `job_service.py` | 삭제(`render_job_manifests` 포함) |

### `src/routers/`
| 파일 | 변경 |
|---|---|
| `routers/workspace_router.py` (새) | prefix `/workspaces`. 401·500은 라우터 수준, 400은 생성·목록, 404는 상세·삭제(job 라우터와 같은 배치). 삭제는 `response_class=Response`, 204 |
| `routers/job_router.py` | 삭제 |

### `src/core/`
| 파일 | 변경 |
|---|---|
| `exception/my_exception.py` | `WORKSPACE_*` 다섯 개와 `TENANT_NOT_READY` 추가, `JOB_*` 네 개 삭제 |
| `exception/validation.py` | `name` → `WORKSPACE_INVALID_NAME` |
| `dependencies.py` | `build_workspace_repository`, `get_workspace_repository`, `get_workspace_service` 추가. job·MongoDB 조립(`build_job_repository`, `get_db`, `get_job_*`) 삭제 |
| `db/mongodb.py` | 삭제 |
| `src/main.py` | workspace 라우터 등록, job 라우터 제거. lifespan에서 MongoDB 연결·인덱스 생성 제거 |

### 테스트
| 파일 | 변경 |
|---|---|
| `tests/fakes.py` | `FakeWorkspaceRepository`(이름 중복·정리 중·한도·네임스페이스 상태를 흉내), `FakeTenantRepository`에 `get` 추가. `FakeJobRepository` 삭제 |
| `tests/test_workspace_schemas.py` (새) | 상태 계산, 응답 enum 값이 phase·desiredState에서 나오는지, 요청 검증 |
| `tests/test_workspace_service.py` (새) | 예외 변환표 전부, `Tenant` 분기, 404 규칙, 정렬·필터 |
| `tests/test_workspace_router.py` (새) | `api-job-*` 라우터 테스트 시나리오를 옮긴다: 401·검증 에러 코드·검사 순서·204 본문 없음·OpenAPI(422 없음, enum 값) |
| `tests/test_workspace_repository.py` | `being terminated` 변환(가짜 객체) |
| `tests/k8s/test_workspace_repository.py` | 네임스페이스 종료 중 생성이 `NamespaceTerminating`인지(operator 없이 `namespace` fixture에 finalizer를 달고 지운 뒤 `create`) |
| `tests/k8s/test_workspace_api.py` (새) | SPEC "테스트 범위"의 클러스터 항목. 아래 "클러스터 테스트 방식" |
| `tests/test_job_models.py`, `test_job_schemas.py`, `test_job_service.py`, `test_job_router.py`, `test_job_repository.py`, `tests/integration/test_job_api.py`, `test_job_repository.py`, `test_job_service.py` | 삭제 |
| `tests/integration/conftest.py`, `tests/integration/test_main.py`, `tests/test_main.py`, `tests/test_dependencies.py`, `tests/test_validation.py`, `tests/test_k8s_names.py` | MongoDB·job 부분 삭제, 이름 코드 갱신 |

### 클러스터 테스트 방식
- HTTP 앱이 아니라 **`WorkspaceService`를 실제 저장소로** 조립해 부른다. 저장소는 API 서비스 계정을 가장한 클라이언트(`api_sa_client`)로 만든다. 그래서 RBAC도 함께 확인된다.
- 앱을 띄우면 lifespan이 PostgreSQL을 요구해 클러스터 테스트가 DB에 묶인다. HTTP 층은 단위 테스트가 가짜 저장소로 확인한다.
- `Tenant`를 `Ready`로 만드는 데는 기존 `operator_process` fixture(tenant operator)를 쓴다.
- 유저 네임스페이스는 `namespace` fixture로 만들지 않고, `Tenant`를 만들어 operator가 만들게 한다(직접 만든 네임스페이스는 남의 것으로 보여 `Ready`가 되지 않는다). `test_operator_tenant.py`의 Tenant fixture를 `tests/k8s/conftest.py`로 올려 함께 쓴다.
- 정리 중 상태는 관리자 클라이언트(`custom_api`)로 CR에 테스트 finalizer를 달고 지워 만든다. 테스트 끝에 finalizer를 뗀다.
- 저장소 수준에서 이미 확인한 것(정리 중 `deleting`, Quota 동시 생성)은 다시 하지 않는다. 서비스 클러스터 테스트는 다음만 본다: API 서비스 계정 권한으로 생성·목록·상세·삭제 한 바퀴, 11번째 생성 `WORKSPACE_LIMIT_EXCEEDED`, 정리 중 이름 `WORKSPACE_NAME_DELETING`, 목록의 `deleting`, 9개일 때 중복·정리 중 이름 뒤 10번째 성공(T6에서 추가, 이름 선조회 확인), `Tenant`가 없으면 `TENANT_NOT_READY`였다가 `Ready`가 된 뒤 생성 성공.
- 네임스페이스 종료 중 변환은 서비스 수준에서 재현하지 않는다. `Tenant` 조회가 먼저 걸러 변환까지 가지 않을 수 있고, 종료 중 네임스페이스에 operator가 apply하면 403 로그가 `operator_process`의 권한 거절 검사에 걸린다. 저장소 클러스터 테스트로 확인한다.

### 문서
| 파일 | 변경 |
|---|---|
| `README.md` | API 표를 workspace로, MongoDB 실행·환경 변수·테스트 DB 안내 삭제 |
| `backend/CLAUDE.md` | 고유 모듈의 job·MongoDB 항목 삭제, workspace 라우터·서비스·스키마 항목 추가, "테스트 예외"를 PostgreSQL·`tests/k8s/` 기준으로 |
| `backend/pyproject.toml` | `pymongo` 의존과 마커 설명의 MongoDB 삭제(`uv lock` 갱신) |
| `docs/overview.md` 71행, `docs/roadmap.md` | 1단계 job 문구, `api-workspace` 체크 |
| `docs/design-notes.md` | 핵심 설계 고민 추가(기능 마칠 때) |

## 데이터 변경
- PostgreSQL: 없음.
- CRD·RBAC: 없음. API 서비스 계정에 이미 `tenants` `get`·`create`, `workspaces` `get`·`list`·`create`·`delete`가 있다(`deploy/rbac/api.yaml`).
- MongoDB `jobs`: 코드에서 없앤다. 로컬 개발 DB의 데이터는 옮기지 않는다. 컨테이너는 개발자가 지운다(README에 한 줄).

## 외부 의존성
- 새 패키지 없음. `pymongo`를 뺀다.

## 리스크 / 확인할 것
- **함수형 `StrEnum`**: 응답 직렬화, `Query` 검증, OpenAPI enum(이름과 다섯 값)이 모두 된다(PLAN 리뷰에서 실측). `module=__name__`을 넘긴다. 정적 검사기가 멤버를 모르지만 이 프로젝트는 쓰지 않는다.
- **job 제거 순서**: job·MongoDB를 **첫 작업**으로 지운다. 나중에 지우면 검증 표의 `name` 코드와 `ERROR_404` example을 두 리소스가 함께 쓰는 중간 상태가 생긴다. 콘솔(`console/src`)은 job API를 쓰지 않아 먼저 지워도 깨지는 곳이 없다. 첫 작업에서 `name` 코드를 `WORKSPACE_INVALID_NAME`으로 바꾸고 `ERROR_404` example도 workspace로 바꾼다.
- **클러스터 테스트 시간**: 한도 테스트는 10개를 만든다. operator가 하위 리소스를 만들지 않으므로 CR만 생겨 빠르다. 테스트마다 새 유저(`t*`)를 써서 Quota 지연이 다른 테스트에 번지지 않게 한다.
- **namespace 종료 중 재현**: 저장소 클러스터 테스트에서 finalizer를 단 네임스페이스는 종료 중에 머문다. 테스트 끝에 finalizer를 떼고 정리되는지 기다린다.
