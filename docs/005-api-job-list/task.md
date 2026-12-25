# TASK: api-job-list

경로는 모두 `backend/` 기준이다. 테스트 케이스는 `plan.md` "테스트" 표를 따른다. 작업마다 끝나면 독립 리뷰를 거친 뒤 작업 확인을 받는다. 이슈 트래커는 설정돼 있지 않아 연동하지 않는다.

## 실행 흐름
1. (순차) T1
2. (순차) T2
3. (순차) T3

작은 기능이라 병렬 묶음이 없다. T1은 스키마와 저장소를 함께 담는다. 둘 다 작고, 저장소 테스트(통합)가 스키마에 의존하지 않지만 나누면 커밋 하나가 너무 작아진다.

## 작업
- [x] T1 [api-job-list] 목록 응답 스키마와 저장소 조회 — 선행: 없음
  - `schemas/job_response.py`: `JobListResponse(items)`, `from_jobs`, `JOB_LIST_RESPONSE_EXAMPLE`
  - `schemas/job_request.py`: `LIST_JOBS_STATUS_EXAMPLES`
  - `repository/job_repository.py`: `find_active_by_owner(owner_id, status)`(조건에 `_NOT_DELETED`, `created_at`·`_id` 내림차순), `_from_document`. 조건에서 `is_deleted: false`를 빼거나 `$ne`로 바꾸면 부분 인덱스를 못 쓴다는 주석을 단다
  - `tests/fakes.py`: `FakeJobRepository.find_active_by_owner`
  - 테스트: `tests/test_job_schemas.py`(`from_jobs` 순서 유지·빈 목록, 응답 example 왕복), `tests/integration/test_job_repository.py`(같은 시각 `_id` 내림차순, 삭제·다른 유저 제외, `status` 필터). 기존 `_job()` 헬퍼는 `status`를 `pending`으로 고정하므로 `status` 인자를 더한다. 통합 테스트는 `uv run pytest -m integration`(MongoDB 필요)으로 확인한다
- [x] T2 [api-job-list] job 서비스의 목록 — 선행: T1
  - `services/job_service.py`: `list_jobs(owner, status) → JobListResponse`
  - 테스트: `tests/test_job_service.py`(소유자가 `owner.id`, `status` 전달, 최신순, 내부 필드 없음, 빈 목록)
- [x] T3 [api-job-list] 라우터 연결과 에러 표·문서 확인 — 선행: T2
  - `routers/job_router.py`: `GET ""`(`CurrentUser` 첫 인자, `status_filter`는 `alias="status"`)
  - 테스트: `tests/test_job_router.py`(SPEC 에러 표의 500을 뺀 모든 행, 자기 것만·삭제 제외·최신순, 같은 시각 ID 순, 필터, 빈 목록, `status` 반복은 마지막 값, 정의되지 않은 쿼리 무시, 토큰 없이 잘못된 `status` → 401, 응답 example, OpenAPI)
  - 루트 `README.md` API 표, `backend/CLAUDE.md` 고유 모듈
  - `docs/design-notes.md`(cursor를 뺀 결정과 "한눈에 보기"), `docs/roadmap.md` 완료 표시
  - `/redoc` 확인(서버 실행 권한이 없으면 사용자에게 요청)
