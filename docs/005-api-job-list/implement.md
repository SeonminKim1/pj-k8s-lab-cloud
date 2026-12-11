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
