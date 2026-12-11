# IMPLEMENT: api-job-list

## 진행 기록
- ▶ 1단계 (순차) T1 시작 — 목록 응답 스키마와 저장소 조회를 만들고, 정렬·조건을 실제 MongoDB에서 확인한다.
- ✔ T1 완료 — `schemas/job_response.py`(`JobListResponse`, example), `schemas/job_request.py`(`status` 쿼리 example), `repository/job_repository.py`(`find_active_by_owner`, `_from_document`), `tests/fakes.py`, `tests/test_job_schemas.py`, `tests/integration/test_job_repository.py`. 단위 286개, 통합 24개 통과.
  - 독립 리뷰: 변이 실험에서 정렬을 `_id`만으로 바꿔도 통합 테스트가 통과했다. 생성 시각이 가장 이른 job을 가장 나중에 만들어(`_id`가 가장 큼) `created_at`이 1차 기준인지 확인하게 고쳤고, 같은 변이가 실패함을 확인했다.
  - 가짜 저장소는 `(created_at, id)` 문자열 비교로 정렬한다. 테스트에서 ID를 직접 넣을 때도 24자 16진수를 쓴다.
- ■ 1단계 완료 — 다음: 2단계 T2 (job 서비스의 목록)
- ▶ 2단계 (순차) T2 시작 — 라우터가 서비스 함수 하나만 부르도록 `JobService.list_jobs`를 더한다.
- ✔ T2 완료 — `services/job_service.py`(`list_jobs`), `tests/test_job_service.py`(목록·필터·빈 목록 3개). 테스트 289개 통과.
  - 독립 리뷰: 고칠 것 없음. 변이(`owner.id` 대신 다른 값, `status` 무시, 순서 뒤집기, 결과 자르기)를 모두 테스트가 잡았다. 필터 테스트가 가짜 저장소 안의 객체를 직접 바꾸던 것을 `model_copy` + `insert`로 고쳤다.
- ■ 2단계 완료 — 다음: 3단계 T3 (라우터 연결과 에러 표·문서 확인)
- ▶ 3단계 (순차) T3 시작 — `GET /api/v1/jobs`를 연결하고, 실제 토큰 흐름으로 SPEC 에러 표를 확인한다.
- ✔ T3 완료 — `routers/job_router.py`(`GET ""`), `schemas/job_request.py`(`ListJobsStatusQuery`), `tests/test_job_router.py`, README·`backend/CLAUDE.md`·design-notes(5.4)·로드맵. 단위 303개, 통합 24개 통과.
  - 독립 리뷰: 라우터 주석이 "인증을 첫 인자로 둬서 401이 먼저"라고 했지만, `user`를 맨 뒤로 옮겨도 테스트가 모두 통과했다. FastAPI가 의존성을 쿼리 검증보다 먼저 풀기 때문이라 주석을 고쳤다. 변이(alias 제거, `status` 무시, 소유자·삭제 조건 제거)는 모두 테스트가 잡았다.
  - `/redoc` 확인: 서버를 띄워 `/redoc` 200, 쿼리 example(`failed`, `running`)과 응답 example, 가입 → 로그인 → 생성 2건 → 목록 최신순, `?status=RUNNING` 400, 토큰 없음 401을 확인했다.

## spec·plan과 달라진 점
- **쿼리 타입 위치**: plan은 라우터에서 `Annotated[JobStatus | None, Query(...)]`로 받는다고 했지만, 라우터가 `models/`를 직접 참조하면 레이어 규칙 위반이라 `schemas/job_request.py`의 `ListJobsStatusQuery`로 옮겼다.
- **검사 순서의 근거**: plan은 "`CurrentUser`를 첫 인자로 둬서" 401이 먼저라고 했다. 실제로는 인자 순서와 상관없이 FastAPI가 의존성을 먼저 푼다. 결과는 spec과 같다.

## 메모
- FastAPI는 OpenAPI example에서 값이 `None`인 필드를 뺀다. `/docs`·`/redoc`의 job example에 `reason`이 보이지 않는다(`api-job-create`부터 그랬다). 라우터 테스트는 `None`을 뺀 example과 비교한다.

## 변경: 2026-12-11 코드 리뷰 반영
- 가짜 저장소의 상태 필터를 `is`에서 `==`로 바꿨다. 실제 저장소는 문자열 값으로 비교하므로, 테스트가 문자열 상태를 넣어도 둘이 같게 동작한다.
- 고치지 않은 것:
  - **문서 하나가 `Job` 검증에 실패하면 목록 전체가 500이다.** 그 문서만 건너뛰면 유저는 job을 못 보는데 개수 한도에는 잡혀, 원인을 알 수 없는 `job_limit_exceeded`를 받는다. 쓰기는 모두 `Job` 모델을 거치므로, 깨진 문서는 숨기지 않고 서버 오류로 드러낸다.
  - **목록이 매니페스트(`resources`)까지 읽는다.** PLAN에서 정한 대로다. 최대 10개이고, 프로젝션으로 빼면 `Job` 검증이 깨진다. 폴링 부하가 문제가 되면 목록용 모델을 따로 둔다.
