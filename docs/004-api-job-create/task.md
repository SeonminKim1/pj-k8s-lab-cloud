# TASK: api-job-create

경로는 모두 `backend/` 기준이다. 테스트 케이스는 `plan.md` "테스트" 표를 따른다. 작업마다 끝나면 독립 리뷰를 거친 뒤 작업 확인을 받는다. 이슈 트래커는 설정돼 있지 않아 연동하지 않는다.

## 실행 흐름
1. (순차) T1
2. (순차) T2
3. (순차) T3
4. (순차) T4

## 작업
- [x] T1 [api-job-create] 요청·응답 스키마, 에러 항목, 검증 매핑 — 선행: 없음
  - `schemas/job_request.py`: `CreateJobRequest`(필드 순서 `name` → `type` → `size`, `type: Literal[JobType.NOTEBOOK]`, `size` 기본 `small`), `CREATE_JOB_EXAMPLES`
  - `schemas/job_response.py`: `JobResponse`, `from_job`, `JOB_RESPONSE_EXAMPLE`
  - `ErrorEnum`에 `JOB_INVALID_NAME`, `VALIDATION_FIELD_ERRORS`에 `name`
  - 테스트: `tests/test_validation.py`(name), `tests/test_job_schemas.py`(기본 크기, 필드 순서에 따른 첫 에러, `from_job`이 내부 필드를 빼고 `size`를 펼침, 응답 example 왕복)
- [x] T2 [api-job-create] job 서비스의 API용 생성 — 선행: T1
  - `services/job_service.py`: `create(owner, request) → JobResponse`
  - `tests/fakes.py`: `FakeJobRepository` 이동. `tests/test_job_service.py`는 공용 `FakeJobRepository`와 `FakeClock(now)`를 쓴다(기존 인자 없는 고정 시계를 지우고 호출부를 고친다)
  - 테스트: `tests/test_job_service.py`에 `create`(소유자, 기본 크기, 응답 필드, 한도·중복 에러)
- [x] T3 [api-job-create] 라우터 연결과 에러 표·문서 확인 — 선행: T2
  - `routers/job_router.py`(`POST /jobs`, 401은 라우터 수준), `main.py`에 `/api/v1`로 등록
  - `tests/fakes.py`: `make_token_service(clock)`
  - 테스트: `tests/test_job_router.py`(SPEC 에러 표의 500을 뺀 모든 행, 정상 응답, `owner_id` 무시, 다른 유저와 같은 이름, 여러 필드 오류 시 `name` 코드, 토큰 없음 401에 job 없음, 요청·응답 example, OpenAPI)
- [x] T4 [api-job-create] 동시 생성 통합 테스트와 문서 — 선행: T3
  - 테스트: `tests/integration/test_job_api.py`(이름이 다른 15개 동시 POST → 201 정확히 10개, 나머지 `job_limit_exceeded`, DB 10개, 슬롯 충돌 1회 이상). 기본 `uv run pytest`에서는 빠지므로 `uv run pytest -m integration`(MongoDB 필요)으로 확인한다
  - 루트 `README.md` API 표, `backend/CLAUDE.md` 고유 모듈
  - `docs/design-notes.md`(설계 고민과 "한눈에 보기"), `docs/roadmap.md` 완료 표시
  - `/redoc` 확인(서버 실행 권한이 없으면 사용자에게 요청)
