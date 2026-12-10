# IMPLEMENT: api-job-create

## 진행 기록
- ▶ 1단계 (순차) T1 시작 — 요청·응답 스키마와 이름 전용 에러 코드를 먼저 만든다. 필드 선언 순서(`name` → `type` → `size`)가 검증 에러 우선순위다.
- ✔ T1 완료 — `schemas/job_request.py`, `schemas/job_response.py`, `ErrorEnum.JOB_INVALID_NAME`, 검증 표에 `name`, `tests/test_job_schemas.py`, `tests/test_validation.py`. 테스트 250개 통과.
  - 기존 `test_validation.py`가 `("body", "name")`을 일반 코드로 확인하고 있어 다른 필드(`size`)로 바꿨다.
  - 독립 리뷰: 고칠 것 없음. 실제 FastAPI 엔드포인트에서 loc·`type` Literal·OpenAPI(`const: "notebook"`, required는 `name`·`type`)를 확인했다. SPEC 에러 표의 이름 사례(빈 값, 숫자로 시작, `-`로 끝남, 공백)를 테스트에 더했다. JSON 본문 경로는 T3 라우터 테스트에서 다시 확인한다.
- ■ 1단계 완료 — 다음: 2단계 T2 (job 서비스의 API용 생성)
