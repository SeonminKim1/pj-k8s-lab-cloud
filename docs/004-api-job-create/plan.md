# PLAN: api-job-create

경로는 모두 `backend/` 기준이다.

## 변경 파일

### `src/schemas/`
- **`job_request.py`** (새 파일)
  - `CreateJobRequest`: 필드 선언 순서가 곧 검증 에러 우선순위다(SPEC "Request").
    - `name: JobName`
    - `type: Literal[JobType.NOTEBOOK]`. 타입이 하나뿐이라 유니언이 아니라 `Literal`로 둔다(유니언은 `loc`에 타입 이름이 끼어 필드별 코드가 깨진다, SPEC "다른 기능에 넘기는 규칙"). `JobType` 전체가 아니라 값 하나만 허용해, 나중에 enum에 `web`이 늘어도 요청이 바로 열리지 않게 한다. 값은 `JobType`에서 가져와 이중 정의가 없다(실측: `"notebook"` → `JobType.NOTEBOOK`, OpenAPI `const: "notebook"`).
    - `size: JobSize = JobSize.SMALL`
  - 요청 example `CREATE_JOB_EXAMPLES`: 필수 필드만(`name`, `type`), 모든 필드.
- **`job_response.py`** (새 파일): `JobResponse`(SPEC 응답 표, 시각은 `ResponseDatetime`)와 `JobResponse.from_job(job)`. `template.size`를 `size`로 펼친다. 응답 example `JOB_RESPONSE_EXAMPLE`.

### `src/models/`
- 변경 없음. `JobName`, `JobSize`, `JobType`, `NotebookTemplate`, `Job`을 그대로 쓴다.

### `src/repository/`
- 변경 없음.

### `src/services/`
- **`job_service.py`**: `create(owner: User, request: CreateJobRequest) → JobResponse`를 더한다.
  - `create_job(owner_id=owner.id, name=request.name, template=NotebookTemplate(size=request.size))` 후 `JobResponse.from_job`.
  - 라우터가 서비스 함수 하나만 부르고 `models.Job`을 다루지 않게 하기 위해서다(`api-auth`의 `AuthService.me`와 같은 방식). 도메인 규칙은 기존 `create_job`에 그대로 있다.
  - 소유자는 `owner.id`만 쓴다. 요청 모델에는 `owner_id` 필드가 없어 본문 값은 버려진다.

### `src/routers/`
- **`job_router.py`** (새 파일): `APIRouter(prefix="/jobs", tags=["jobs"], responses={400, 401, 500})`. job API는 모두 인증이 필요해 401도 라우터 수준에 둔다.
  - `POST ""`(201): `user: CurrentUser`, `body: CreateJobRequest`(`Body(openapi_examples=...)`), `job_service.create(owner=user, request=body)`.

### `src/core/` / `src/main.py`
- **`core/exception/my_exception.py`**: `JOB_INVALID_NAME`(SPEC "새 `ErrorEnum`").
- **`core/exception/validation.py`**: `VALIDATION_FIELD_ERRORS`에 `"name": JOB_INVALID_NAME`.
- **`main.py`**: `job_router`를 `/api/v1`로 등록.
- `core/dependencies.py`: 변경 없음(`get_job_service`가 이미 있다).

### 테스트
| 파일 | 확인하는 것 |
|---|---|
| `tests/fakes.py` | `test_job_service.py`의 `FakeJobRepository`를 옮기고, 그 파일의 중복 `FakeClock`도 공용 것으로 바꾼다(라우터 테스트도 쓴다). 고정 설정·주입 시계로 `TokenService`를 만드는 `make_token_service(clock)`를 더한다. 기존 auth 테스트 세 곳의 같은 생성 코드는 이번에 바꾸지 않는다(범위 밖 리팩터링) |
| `tests/test_validation.py` | `("body", "name")` → `JOB_INVALID_NAME` |
| `tests/test_job_service.py` | `create`: 소유자가 `owner.id`, 기본 크기 `small`, 응답에 내부 필드 없음, 한도·중복 에러가 그대로 나감 |
| `tests/test_job_router.py` | `TestClient` + `dependency_overrides`(가짜 job·user 저장소, 고정 토큰 서비스). 실제 토큰으로 인증해 401 경로도 그대로 탄다. SPEC 에러 표의 500을 뺀 모든 행의 상태·`code`. 정상: 타입과 이름만 → `small`·`pending`·201, 응답 필드 집합. 본문 `owner_id` 무시. 다른 유저와 같은 이름 허용. 여러 필드가 함께 틀리면 `name` 코드. 토큰 없이 올바른 body → 401이고 저장소에 job 없음. 요청 example 전송, 응답 example 검증, OpenAPI(201, 400·401·500, Bearer 스킴, 422 없음) |
| `tests/integration/test_job_api.py` | 실제 MongoDB + lifespan: 가입 → 로그인 → 같은 토큰으로 이름이 모두 다른 15개를 스레드 풀에서 동시에 POST → 201이 정확히 10개, 나머지는 `job_limit_exceeded`(이름이 같으면 `job_name_duplicated`가 섞이므로 다르게 한다). DB에도 삭제되지 않은 job이 10개. `JobRepository.insert`를 감싸 `JobSlotConflictError`가 한 번 이상 났음을 단언해, 경합 없이 통과하지 않게 한다 |

### 문서
- 루트 `README.md` API 표: `POST /api/v1/jobs`.
- `backend/CLAUDE.md` "고유 모듈": `job_service.py`에 `create`(API용, 응답 변환), `schemas/job_request.py`의 필드 순서 규칙.
- `docs/design-notes.md`, `docs/roadmap.md`: 마지막 작업에서.

## 데이터 변경
- 없음. `jobs`에 기존 `create_job`으로만 쓴다. 새 필드·인덱스가 없다.

## 외부 의존성
- 없음.

## 리스크 / 확인할 것
- **동시성 통합 테스트의 실제 경합**: `with TestClient(app)`에 스레드 15개로 POST를 보내면 요청 15개가 한 이벤트 루프에서 동시에 처리됨을 리뷰에서 실측했다(최대 동시 15). 경합이 실제로 일어났는지는 슬롯 충돌 횟수로 단언한다.
- **`name` 필드 코드의 범위**: 검증 표가 필드 이름 기준이라 이후 다른 리소스의 `name`도 `job_invalid_name`이 된다. SPEC에 적었고 `backend/CLAUDE.md`에도 남긴다.
