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
- ▶ 3단계 (순차) T3 시작 — `POST /api/v1/jobs`를 연결하고, 실제 토큰 흐름으로 SPEC 에러 표를 확인한다.
- ✔ T3 완료 — `routers/job_router.py`, `main.py` 등록, `tests/fakes.py`(`make_token_service`), `tests/test_job_router.py`. 테스트 282개 통과.
  - 독립 리뷰: 고칠 것 없음. SPEC 401 행의 만료·없는 유저 사례를 라우터 테스트에 더했고, parametrize 값을 바꾸던 `kwargs.pop`을 복사본에서 하도록 고쳤다. `test_auth_router.py`의 자체 토큰 서비스 조립은 범위 밖이라 그대로 둔다(plan).
- ■ 3단계 완료 — 다음: 4단계 T4 (동시 생성 통합 테스트와 문서)
- ▶ 4단계 (순차) T4 시작 — 실제 MongoDB에서 HTTP 동시 생성이 한도를 넘지 않는지 확인하고 문서를 갱신한다.
- ✔ T4 완료 — `tests/integration/test_job_api.py`, README API 표, `backend/CLAUDE.md` 고유 모듈, `docs/design-notes.md` 5장(5.1~5.3)·"한눈에 보기", `docs/roadmap.md`. 기본 282개, 통합 22개 통과(동시성 테스트 5회 반복 통과).
  - 독립 리뷰 반영: 설계 기록 5.2·5.3에 빠진 선택지를 넣었다. 리뷰어 변이 검사(직렬로 바꾸면 충돌 단언만 실패, 실제 충돌 55~64회)를 5.3 검증에 적고, "한눈에 보기"의 중복을 HTTP 경로 중심으로 고쳤다.
  - `/redoc` 확인은 서버 실행이 필요해 사용자에게 요청했다. 요청·응답 example과 OpenAPI 구조는 라우터 테스트로 확인했다.
- ■ 4단계 완료 — 모든 작업 완료. 다음: `/code-review`

## 코드 리뷰 반영
- 정확성 버그는 없었다. nit 4건 중 3건을 반영했다.
  - job 이름 규칙 문구를 `k8s_names.JOB_NAME_RULE` 하나로 모았다(길이는 `JOB_NAME_MAX_LENGTH`에서). 검증 에러, `JOB_INVALID_NAME` 메시지, `/docs` 설명이 함께 쓴다.
  - `JobService.create`가 처리하지 않는 타입이면 notebook을 만들지 않고 `ValueError`(500)로 실패한다. 요청 스키마만 넓히는 실수를 막는다.
- 반영하지 않음: 검증 표의 `name`이 전역이라 다른 리소스의 `name`도 `job_invalid_name`을 받는다는 지적. SPEC에서 정한 결정이고, 이름 필드가 생기는 기능에서 표를 다시 본다(`backend/CLAUDE.md`).
