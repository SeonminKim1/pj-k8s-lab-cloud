# PLAN: api-job-delete

경로는 모두 `backend/` 기준이다.

## 변경 파일

### `src/schemas/`
- 변경 없음. 경로 타입은 상세의 `JobIdPath`, 에러 문서는 `ERROR_404`를 그대로 쓴다.

### `src/models/`
- 변경 없음.

### `src/repository/`
- 변경 없음. `soft_delete`가 이미 SPEC "비즈니스 로직 단계" 2와 같다(`_to_object_id` 형식 검사, 조건부 `update_one` 한 번, `modified_count == 1`).

### `src/services/`
- **`job_service.py`**: `delete_job`의 인자를 `owner_id: UserId`에서 `owner: User`로 바꾼다. 저장소에는 `owner.id`를 넘긴다. 반환은 그대로 `None`, 없으면 `JOB_NOT_FOUND`.
  - **근거**: 라우터는 `CurrentUser`를 읽지 않고 서비스에 그대로 넘긴다(`backend/CLAUDE.md` "레이어 규칙의 예외"). 라우터가 `user.id`를 꺼낼 수 없으므로 서비스가 `User`를 받아야 한다. `get_job`·`list_jobs`와도 모양이 같아진다.
  - **버린 대안**: `create`/`create_job`처럼 API용 `delete`를 따로 두는 것. `create_job`은 템플릿 입력을 받는 도메인 함수라 나눌 이유가 있지만, 삭제는 인자가 `owner`와 `job_id`뿐이라 감쌀 내용이 없다. 지금 `delete_job`을 부르는 곳은 테스트뿐이고, operator는 유저 단위로 삭제하지 않는다.

### `src/routers/`
- **`job_router.py`**: `DELETE "/{job_id}"`.
  - `status_code=204`, `response_class=Response`, 반환 타입 `None`. `response_class`가 없으면 FastAPI가 본문 없는 204에도 `content-type: application/json`을 붙인다(SPEC "Response", 리뷰에서 직접 확인).
  - `job_id: JobIdPath`(제약 없음), `responses`에 `ERROR_404`. 401·500은 라우터 수준에 있다. 400은 붙이지 않는다.
  - `description`의 에러 경로는 `docs/007-api-job-delete/spec.md`.
  - 28~29줄 주석("상세는 검증할 입력이 없어 400을 내지 않는다")을 상세·삭제 둘 다로 고친다.

### `src/core/` / `src/main.py`
- 변경 없음. `MyApiError` 핸들러가 404를 JSON으로 돌려주고, `build_openapi`가 422를 지운다.

### 테스트
| 파일 | 확인하는 것 |
|---|---|
| `tests/test_job_service.py` | `delete_job` 호출을 `owner=_user(...)`로 바꾼다. 확인 내용(soft delete, 시계 시각, 네 가지 404)은 그대로 |
| `tests/integration/test_job_service.py` | `test_concurrent_delete_same_job`의 호출을 `owner=`로 바꾼다. 이 파일에는 `_user` 헬퍼가 없어 단위 테스트의 것과 같은 헬퍼를 둔다(공용으로 옮기지 않는다: 두 파일뿐이다) |
| `tests/test_job_router.py` | 정상 204(본문 `b""`, `content-type` 없음), 그 뒤 상세 404·목록에서 빠짐·같은 이름으로 다시 생성 201. 10개에서 하나 지우면 11번째 생성 201. 네 가지 404(없는 ID, 남의 job, 이미 지운 job, 형식이 틀린 ID: 대문자 16진수 포함) 본문이 같고 남의 job은 지워지지 않음(주인에게 여전히 보임). 가짜 저장소의 `soft_delete`도 실제 `_to_object_id`를 불러 대문자 ID 404가 여기서 확인된다. 토큰 없이 잘못된 ID → 401. 두 번 지우면 두 번째 404. 본문·쿼리는 무시. OpenAPI(응답 집합 `{204, 401, 404, 500}`, `responses["204"] == {"description": "Successful Response"}`, 404 example `job_not_found`, Bearer 스킴, path 파라미터 제약 없음과 example) |

- `tests/fakes.py`의 `soft_delete`는 이미 있어 바꾸지 않는다.
- 통합 테스트는 더하지 않는다. 실제 DB의 조건부 갱신은 `tests/integration/test_job_repository.py`의 `test_soft_delete_conditions`와 동시 삭제 테스트가 이미 확인한다.
- TestClient의 `.delete()`는 `json=`을 받지 않는다. 본문을 붙인 요청은 `client.request("DELETE", ...)`로 보낸다(`_App` 헬퍼도 이것으로 만든다).
- SPEC "검사 순서"의 프레임워크 처리 행(307·405·`%2F`)은 테스트하지 않는다. 이 API의 동작이 아니고, 상세도 테스트하지 않았다.

### 문서
- 루트 `README.md` API 표: `DELETE /api/v1/jobs/{job_id}`.
- `backend/CLAUDE.md` "고유 모듈": `error_response.py`의 "404는 상세에만"을 "상세·삭제에"로, `job_service.py`에 "삭제(`delete_job`)도 `User`를 받는다".
- `docs/design-notes.md`, `docs/roadmap.md`: 마지막 작업에서. 설계 고민 후보는 "이미 지운 job의 재삭제를 멱등 성공이 아닌 404로 둔 결정"과 "operator가 문서를 통째로 바꾸면 삭제를 덮어쓰는 위험을 필드 단위 갱신 규칙으로 넘긴 것"이다.

## 데이터 변경
- 없음. 새 컬렉션·필드·인덱스가 없다. `_id` 조건이라 기본 인덱스로 한 문서만 갱신한다.

## 외부 의존성
- 없음.

## 리스크 / 확인할 것
- **`delete_job` 인자 변경**: 부르는 곳은 테스트뿐이라(`grep` 확인) 함께 고친다. 전체 테스트와 통합 테스트로 확인한다.
- **`response_class=Response`와 OpenAPI**: 204 문서 모양이 기본과 같은지(`{"description": ...}`, content 없음) OpenAPI 테스트로 고정한다.
