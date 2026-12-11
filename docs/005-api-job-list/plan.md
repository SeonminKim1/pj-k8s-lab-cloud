# PLAN: api-job-list

경로는 모두 `backend/` 기준이다.

## 변경 파일

### `src/schemas/`
- **`job_request.py`**: 목록 쿼리 `status`의 `/docs` example 상수 `LIST_JOBS_STATUS_EXAMPLES`(예: `failed`). 쿼리가 하나뿐이라 요청 모델은 만들지 않는다.
- **`job_response.py`**: `JobListResponse(items: list[JobResponse])`와 `JobListResponse.from_jobs(jobs)`, 응답 example `JOB_LIST_RESPONSE_EXAMPLE`(항목 2개, 상태가 다른 것). 항목 example은 기존 `JOB_RESPONSE_EXAMPLE`을 재사용한다.

### `src/models/`
- 변경 없음. `JobStatus`, `Job`을 그대로 쓴다.

### `src/repository/`
- **`job_repository.py`**
  - `find_active_by_owner(*, owner_id, status) -> list[Job]`: 조건 `{owner_id, is_deleted: false}`에 `status`가 있으면 더한다. `sort([("created_at", -1), ("_id", -1)])`.
    - 조건에 `is_deleted: false`가 그대로 들어가야 부분 인덱스(`uniq_owner_slot`)를 쓸 수 있다(`_NOT_DELETED` 재사용).
    - 정렬을 DB에서 하는 이유: 나중에 페이지네이션을 더하면 같은 정렬에 범위 조건만 붙이면 된다(SPEC "다른 기능에 넘기는 규칙"). 서비스에서 정렬하면 그때 옮겨야 한다.
  - `_from_document(document) -> Job`: `_id`(ObjectId)를 문자열 `id`로 바꾼다. 기존 `_to_document`의 반대이고, ObjectId 변환은 이 모듈에서만 한다는 규칙을 지킨다.
  - 매니페스트(`resources`)까지 통째로 읽는다. 최대 10개라 크기 부담이 작고, 프로젝션으로 빼면 `Job` 모델 검증이 깨진다.

### `src/services/`
- **`job_service.py`**: `list_jobs(*, owner: User, status: JobStatus | None) -> JobListResponse`.
  - `find_active_by_owner(owner_id=owner.id, status=status)` 결과를 `JobListResponse.from_jobs`로 바꾼다. 소유자는 `owner.id`만 쓴다.

### `src/routers/`
- **`job_router.py`**: `GET ""`(200).
  - `user: CurrentUser`를 첫 인자로 둔다. 인증 의존성이 쿼리 검증보다 먼저 실패한다(SPEC "검사 순서", 리뷰에서 실측).
  - 쿼리는 `status_filter: Annotated[JobStatus | None, Query(alias="status", openapi_examples=...)] = None`. 파라미터 이름을 `status`로 두면 이 모듈이 import한 `fastapi.status`를 가린다.
  - 400·401·500 응답 문서는 라우터 수준에 이미 있다. 200 example만 붙인다.
  - `description`의 에러 경로는 `docs/005-api-job-list/spec.md`.

### `src/core/` / `src/main.py`
- 변경 없음. 쿼리 검증 에러는 기존 표에서 `INVALID_PARAMETER`가 된다(SPEC "새 `ErrorEnum`").

### 테스트
| 파일 | 확인하는 것 |
|---|---|
| `tests/fakes.py` | `FakeJobRepository.find_active_by_owner`: 삭제 안 된 자기 job, `status` 필터, (`created_at`, `id`) 내림차순. 가짜 ID는 같은 길이의 16진수라 문자열 비교가 생성 순서와 같다 |
| `tests/test_job_service.py` | `list_jobs`: 소유자가 `owner.id`, `status` 전달, 응답에 내부 필드 없음, 빈 목록 |
| `tests/test_job_router.py` | SPEC 에러 표의 500을 뺀 모든 행(401, 잘못된 `status`·빈 값·대문자). 정상: 자기 것만·삭제 제외·최신순, 같은 시각이면 ID 내림차순, 필터, 빈 목록 `{"items": []}`, `status` 반복은 마지막 값, 정의되지 않은 쿼리(`status_filter` 포함)는 무시. 토큰 없이 잘못된 `status` → 401. 응답 example 검증, OpenAPI(200, 쿼리 이름 `status`와 그 스키마의 `$ref`가 `JobStatus`, 422 없음) |
| `tests/integration/test_job_repository.py` (기존 파일에 추가) | 실제 MongoDB에서 `find_active_by_owner`: 같은 `created_at`(기존 `_job()` 헬퍼가 같은 시각을 넣는다)의 job 여러 개가 `_id` 내림차순, 삭제된 job·다른 유저 job 제외, `status` 필터. 정렬·조건이 실제 쿼리에서 맞는지는 가짜 저장소로 확인할 수 없어서 둔다 |

### 문서
- 루트 `README.md` API 표: `GET /api/v1/jobs`.
- `backend/CLAUDE.md` "고유 모듈": `job_repository.py`의 `find_active_by_owner`(조건에 `is_deleted: false`를 넣어야 부분 인덱스를 씀), `job_response.py`의 `JobListResponse`.
- `docs/design-notes.md`, `docs/roadmap.md`: 마지막 작업에서. 설계 고민은 "10개 한도에서 cursor 페이지네이션을 뺀 결정"이다.

## 데이터 변경
- 없음. 새 컬렉션·필드·인덱스가 없다. 조회는 기존 부분 인덱스 `uniq_owner_slot`의 `owner_id` 접두를 쓰고, 정렬은 MongoDB가 인덱스 없이 메모리에서 한다(최대 10개). 리뷰에서 explain으로 `uniq_owner_slot` IXSCAN 후 SORT임을 확인했다.

## 외부 의존성
- 없음.

## 리스크 / 확인할 것
- **부분 인덱스 사용**: 조건에서 `is_deleted: false`를 빼거나 다른 형태(`$ne: true`)로 쓰면 부분 인덱스를 못 쓰고 컬렉션을 훑는다. 삭제된 job은 계속 쌓이므로 저장소 주석과 `backend/CLAUDE.md`에 남긴다.
- **가짜 저장소와 실제 쿼리의 어긋남**: 라우터·서비스 테스트는 가짜의 정렬을 믿는다. 실제 쿼리는 통합 테스트로만 확인된다.
