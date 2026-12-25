# TASK: api-job-get

경로는 모두 `backend/` 기준이다. 테스트 케이스는 `plan.md` "테스트" 표를 따른다. 작업마다 끝나면 독립 리뷰를 거친 뒤 작업 확인을 받는다. 이슈 트래커는 설정돼 있지 않아 연동하지 않는다.

## 실행 흐름
1. (순차) T1
2. (순차) T2
3. (순차) T3

작은 기능이라 병렬 묶음이 없다. `ErrorEnum` 추가 작업은 없다(`JOB_NOT_FOUND` 재사용). `ERROR_404`는 라우터만 쓰므로 T3에 둔다.

## 작업
- [x] T1 [api-job-get] 저장소의 job ID 형식 검사와 단건 조회 — 선행: 없음
  - `repository/job_repository.py`: `_to_object_id`(소문자 16진수 24자만, `re.fullmatch`), `find_active_by_id(owner_id, job_id)`(형식이 틀리면 DB를 읽지 않음, 조건에 `_NOT_DELETED`), `soft_delete`가 `_to_object_id`를 쓰게 변경
  - `tests/fakes.py`: `FakeJobRepository.find_active_by_id`
  - 테스트: `tests/test_job_repository.py`(새 파일, DB 없이 형식이 틀린 ID 6종에서 `find_active_by_id` None·`soft_delete` False, 컬렉션 자리에 `object()`), `tests/integration/test_job_repository.py`(`find_active_by_id` 자기 것만·삭제 제외·대문자 None, `test_soft_delete_conditions`에 대문자 ID → False. 성공 삭제(True) **전에** 확인해야 살아 있는 job이 대문자 ID로 삭제되지 않음을 본다). 통합 테스트는 `uv run pytest -m integration`(MongoDB 필요)으로 확인한다
- [x] T2 [api-job-get] job 서비스의 상세 — 선행: T1
  - `services/job_service.py`: `get_job(owner, job_id) → JobResponse`, 없으면 `JOB_NOT_FOUND`
  - 테스트: `tests/test_job_service.py`(소유자가 `owner.id`, 내부 필드 없음, 없음·남의 것·삭제됨 → `JOB_NOT_FOUND`)
- [x] T3 [api-job-get] 라우터 연결과 에러 표·문서 확인 — 선행: T2
  - `schemas/error_response.py`: `ERROR_404`
  - `routers/job_router.py`: `GET "/{job_id}"`(제약 없는 `Path`, example), `ERROR_400`을 라우터 수준에서 생성·목록 엔드포인트로 이동
  - 테스트: `tests/test_job_router.py`(SPEC 에러 표의 500을 뺀 모든 행, 정상 200·`failed`의 `reason`, 404 본문 네 경우 동일, 토큰 없이 잘못된 ID → 401, 정의되지 않은 쿼리 무시, 응답 example, OpenAPI 응답 집합 `{200, 401, 404, 500}`·404 example `job_not_found`·path 파라미터에 제약 없음과 example), `tests/integration/test_job_api.py`(HTTP 생성 → 상세 200, 대문자 ID 404)
  - 루트 `README.md` API 표, `backend/CLAUDE.md` 고유 모듈
  - `docs/design-notes.md`(대문자 ObjectId와 형식 에러를 404로 둔 결정, "한눈에 보기"), `docs/roadmap.md` 완료 표시
  - `/redoc` 확인(서버 실행 권한이 없으면 사용자에게 요청)
