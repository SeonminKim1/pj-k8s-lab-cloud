# PLAN: api-job-get

경로는 모두 `backend/` 기준이다.

## 변경 파일

### `src/schemas/`
- **`error_response.py`**: `ERROR_404`(설명 "없음·남의 것·삭제됨·잘못된 ID", example `JOB_NOT_FOUND` 본문). 지금은 job만 404를 내므로 example을 job으로 둔다. 다른 리소스가 404를 내면 그때 example을 나눈다.
- **`job_response.py`**: 변경 없음. 상세 응답은 `JobResponse`, example은 `JOB_RESPONSE_EXAMPLE`을 그대로 쓴다.

### `src/models/`
- 변경 없음.

### `src/repository/`
- **`job_repository.py`**
  - `_to_object_id(job_id: str) -> ObjectId | None`: job ID 형식 검사의 유일한 곳. `re.fullmatch(r"[0-9a-f]{24}", job_id)`가 아니면 None(SPEC "job ID 형식").
  - `find_active_by_id(*, owner_id, job_id) -> Job | None`: `_to_object_id`가 None이면 DB를 읽지 않고 None. 아니면 `find_one({"_id": ..., "owner_id": ..., **_NOT_DELETED})`를 `_from_document`로 바꾼다.
  - `soft_delete`: `ObjectId.is_valid` 대신 `_to_object_id`를 쓴다(대문자 ID는 이제 False).

### `src/services/`
- **`job_service.py`**: `get_job(*, owner: User, job_id: str) -> JobResponse`. `find_active_by_id(owner_id=owner.id, job_id=job_id)`가 None이면 `MyApiError(ErrorEnum.JOB_NOT_FOUND)`, 아니면 `JobResponse.from_job`. 형식은 보지 않는다(저장소가 본다).
  - 이름은 `get_job`이고, `list_jobs`처럼 API용으로 `User`를 받는다. 기존 `delete_job`은 `owner_id`를 받으므로 `api-job-delete`에서 API용 인자를 맞출지 정한다.

### `src/routers/`
- **`job_router.py`**: `GET "/{job_id}"`(200).
  - `job_id: Annotated[str, Path(description=..., openapi_examples=...)]`. example 값은 `JOB_RESPONSE_EXAMPLE["id"]`를 쓴다. 길이·패턴 제약을 걸지 않는다. 걸면 FastAPI가 400(`INVALID_PARAMETER`)을 내 "잘못된 ID도 404" 규칙이 깨진다.
  - `responses`에 `ERROR_404`와 200 example(`JOB_RESPONSE_EXAMPLE`). 401·500은 라우터 수준에 있다.
  - **`ERROR_400`을 라우터 수준에서 빼고 생성·목록 엔드포인트의 `responses`로 옮긴다.** 상세는 검증할 입력이 없어 400을 내지 않는데, 라우터 수준에 두면 `/docs`에 보인다(스택 파일 "API 문서": 실제로 돌려주는 상태 코드만). 기존 OpenAPI 테스트는 응답 집합만 비교해 그대로 통과한다.
  - `description`의 에러 경로는 `docs/006-api-job-get/spec.md`.

### `src/core/` / `src/main.py`
- 변경 없음. `JOB_NOT_FOUND`는 이미 있고, `MyApiError` 핸들러가 404로 바꾼다.

### 테스트
| 파일 | 확인하는 것 |
|---|---|
| `tests/fakes.py` | `FakeJobRepository.find_active_by_id`: 삭제 안 된 자기 job 중 ID가 같은 것. 형식 검사는 흉내 내지 않는다(가짜 ID는 모두 소문자 24자라 틀린 형식은 어차피 맞는 job이 없다) |
| `tests/test_job_repository.py` (새 파일) | DB 없이: 형식이 틀린 ID(대문자, 23·25자, 비16진수, 끝 `\n`, 빈 값)는 `find_active_by_id`가 None, `soft_delete`가 False이고 컬렉션을 건드리지 않는다(`test_user_repository.py`처럼 컬렉션 자리에 `object()`) |
| `tests/test_job_service.py` | `get_job`: 소유자가 `owner.id`, 응답에 내부 필드 없음. 없음·남의 것·삭제됨은 `JOB_NOT_FOUND` |
| `tests/test_job_router.py` | SPEC 에러 표의 500을 뺀 모든 행. 정상 200(목록 항목과 같은 모양, `failed`면 `reason`). 404 본문이 네 경우 모두 같음. 토큰 없이 잘못된 ID → 401. 응답 example 검증, 정의되지 않은 쿼리는 무시. OpenAPI(응답 집합이 `{200, 401, 404, 500}`, 404의 example `job_not_found`, path 파라미터에 제약 없음과 example) |
| `tests/integration/test_job_repository.py` (기존 파일에 추가) | 실제 MongoDB에서 `find_active_by_id`: 자기 것만, 삭제된 job은 None, 대문자 ID는 None. `test_soft_delete_conditions`에 대문자 ID → False 추가 |
| `tests/integration/test_job_api.py` (기존 파일에 추가) | HTTP로 만든 job을 그 `id`로 상세 조회 200, 대문자로 바꾼 같은 ID는 404. 가짜 저장소로는 형식 검사가 라우터까지 이어지는지 확인할 수 없어서 둔다 |

### 문서
- 루트 `README.md` API 표: `GET /api/v1/jobs/{job_id}`.
- `backend/CLAUDE.md` "고유 모듈": `error_response.py`에 `ERROR_404`, `job_repository.py`에 "job ID 형식 검사는 `_to_object_id`에서만(소문자 24자)", `job_service.py` 설명에 상세.
- `docs/design-notes.md`, `docs/roadmap.md`: 마지막 작업에서. 설계 고민은 "ObjectId가 대문자도 받아 한 job에 URL이 여럿 생기는 문제와, 형식 에러를 400이 아닌 404로 둔 결정"이다.

## 데이터 변경
- 없음. 새 컬렉션·필드·인덱스가 없다. `_id` 조건이라 기본 `_id` 인덱스로 한 문서만 읽는다.

## 외부 의존성
- 없음. `re`는 표준 라이브러리다.

## 리스크 / 확인할 것
- **`soft_delete` 동작 변경**: 대문자 ID가 이제 삭제되지 않는다. 지금 부르는 곳은 서비스 `delete_job`과 테스트뿐이고 API가 없다. 기존 테스트는 소문자 ID만 써서 깨지지 않을 것으로 보지만, T 작업에서 전체 테스트로 확인한다.
- **가짜 저장소와 실제 형식 검사의 어긋남**: 라우터 테스트의 대문자 ID 404는 가짜에서 "맞는 job이 없어서" 통과한다. 실제 형식 검사는 저장소 단위 테스트와 통합 테스트로만 확인된다.
