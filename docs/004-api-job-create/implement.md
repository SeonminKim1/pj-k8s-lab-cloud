# IMPLEMENT: api-job-create

## 진행 기록
- ▶ 1단계 (순차) T1 시작 — 요청·응답 스키마와 이름 전용 에러 코드를 먼저 만든다. 필드 선언 순서(`name` → `type` → `size`)가 검증 에러 우선순위다.
- ✔ T1 완료 — `schemas/job_request.py`, `schemas/job_response.py`, `ErrorEnum.JOB_INVALID_NAME`, 검증 표에 `name`, `tests/test_job_schemas.py`, `tests/test_validation.py`. 테스트 250개 통과.
  - 기존 `test_validation.py`가 `("body", "name")`을 일반 코드로 확인하고 있어 다른 필드(`size`)로 바꿨다.
  - 독립 리뷰: 고칠 것 없음. 실제 FastAPI 엔드포인트에서 loc·`type` Literal·OpenAPI(`const: "notebook"`, required는 `name`·`type`)를 확인했다. SPEC 에러 표의 이름 사례(빈 값, 숫자로 시작, `-`로 끝남, 공백)를 테스트에 더했다. JSON 본문 경로는 T3 라우터 테스트에서 다시 확인한다.
- ■ 1단계 완료 — 다음: 2단계 T2 (job 서비스의 API용 생성)
- ▶ 2단계 (순차) T2 시작 — 라우터가 서비스 함수 하나만 부르도록 `JobService.create`를 더하고, 가짜 job 저장소를 공용으로 옮긴다.
- ✔ T2 완료 — `JobService.create`, `tests/fakes.py`(`FakeJobRepository` 이동), `tests/test_job_service.py`(공용 `FakeClock(now)` 사용, `create` 테스트 3개). 테스트 253개 통과.
  - 독립 리뷰: 고칠 것 없음. 기존 job 서비스 테스트 10개가 모두 남았고 순환 import가 없다. `create`가 `request.type`을 보지 않는 이유와 타입 추가 시 나눌 위치를 docstring에 적었다.
- ■ 2단계 완료 — 다음: 3단계 T3 (라우터 연결과 에러 표·문서 확인)
