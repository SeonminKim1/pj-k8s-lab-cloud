# TASK: api-job-delete

경로는 모두 `backend/` 기준이다. 테스트 케이스는 `plan.md` "테스트" 표를 따른다. 작업마다 끝나면 독립 리뷰를 거친 뒤 작업 확인을 받는다. 이슈 트래커는 설정돼 있지 않아 연동하지 않는다.

## 실행 흐름
1. (순차) T1
2. (순차) T2

저장소·스키마·`ErrorEnum` 변경이 없어 TASK 기본 순서의 T1~T3에 해당하는 작업이 없다. 서비스 인자 변경과 라우터 연결 두 작업뿐이다.

## 작업
- [x] T1 [api-job-delete] job 서비스 삭제의 인자를 `User`로 — 선행: 없음
  - `services/job_service.py`: `delete_job(*, owner: User, job_id: str) -> None`, 저장소에 `owner.id`
  - 테스트: `tests/test_job_service.py`의 `delete_job` 호출을 모두 `owner=_user(...)`로(목록·상세 테스트의 준비 호출 포함, 확인 내용은 그대로), `tests/integration/test_job_service.py`에 `_user` 헬퍼(`User` import, `created_at`는 고정 시각)를 두고 동시 삭제 테스트를 `owner=`로. 통합 테스트는 `uv run pytest -m integration`(MongoDB 필요)으로 확인한다
- [x] T2 [api-job-delete] 라우터 연결과 에러 표·문서 확인 — 선행: T1
  - `routers/job_router.py`: `DELETE "/{job_id}"`(`status_code=204`, `response_class=Response`, 반환 타입 `None`, `JobIdPath`, `ERROR_404`, `summary`·`description`에 `_DELETE_ERRORS_DOC`(에러 경로 007 spec)), 400 부착 주석을 상세·삭제로
  - 테스트: `tests/test_job_router.py`(`_App`에 `delete` 헬퍼는 `client.request("DELETE", ...)`. 정상 204·본문 없음·`content-type` 없음, 삭제 뒤 상세 404·목록에서 빠짐·같은 이름 재생성 201, 10개에서 하나 지우고 생성 201, 네 가지 404 본문 동일·남의 job 남음, 재삭제 404, 토큰 없이 잘못된 ID → 401, 본문·쿼리 무시, OpenAPI 응답 집합 `{204, 401, 404, 500}`·204 문서 모양·404 example·Bearer·path 파라미터 제약 없음과 example)
  - 루트 `README.md` API 표, `backend/CLAUDE.md` 고유 모듈(`error_response.py`, `job_service.py`)
  - `docs/design-notes.md`(재삭제를 404로 둔 결정, operator 필드 단위 갱신 규칙, "한눈에 보기"), `docs/roadmap.md` 완료 표시
  - `/redoc` 확인(서버 실행 권한이 없으면 사용자에게 요청)
