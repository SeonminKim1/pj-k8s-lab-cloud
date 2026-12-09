# IMPLEMENT: domain-job

## 진행 기록
- ▶ 1단계 (병렬) T1, T3 시작 — 다른 작업이 기대는 형식 규칙·모델과 에러·시계를 먼저 만든다. 하나씩 진행한다.
- ✔ T1 완료 — `models/k8s_names.py`, `models/job_models.py`, `tests/test_k8s_names.py`, `tests/test_job_models.py`. 테스트 39개 통과.
  - 독립 리뷰 반영: 이미지 태그 문법 검사·다이제스트 거절, `Job`의 namespace 일관성 검증, 시각은 시간대 있는 값만(`AwareDatetime`). 모델 검증 테스트(`test_job_models.py`)는 plan에 없던 파일로 추가.
- ✔ T3 완료 — `ErrorEnum` 3개, `core/clock.py`(`Clock`, `SystemClock`, `truncate_to_millis`), `tests/test_clock.py`. 테스트 41개 통과.
  - 독립 리뷰 반영: 한도 초과 메시지에서 숫자 10을 뺌(`MAX_JOBS_PER_USER`와 따로 놀지 않게).
- ✔ T2 완료 — `services/job_templates.py`, `tests/test_job_templates.py`. 테스트 52개 통과.
  - 리뷰 전 수정: 리소스끼리 metadata dict 공유 제거.
  - 독립 리뷰 반영: 보안 테스트에 `runAsUser`·`fsGroup` 확인 추가, selector·리소스 양 dict도 공유하지 않게 정리. `automountServiceAccountToken: false` 추가(spec 보안 설정에도 추가).
- ✔ T4 완료 — `repository/job_repository.py`, `pyproject.toml` 마커, `tests/integration/conftest.py`, `tests/integration/test_job_repository.py`. 기본 52개, 통합 8개 통과.
  - 독립 리뷰 반영: 충돌 구분에 인덱스 이름 대비책 추가, 통합 테스트 보강(`is_deleted` 저장, 실제 매니페스트 저장, 인덱스 재생성), MongoDB가 꺼져 있으면 2초 만에 실패. 슬롯·이름 동시 충돌 시 결과를 spec·plan에 명시.

- ▶ 3단계 (순차) T5 시작 — 앞 작업을 묶어 생성·삭제 규칙을 완성한다.
- ✔ T5 완료 — `services/job_service.py`, `repository/job_repository.py`(`new_id`), `tests/test_job_service.py`. 기본 65개, 통합 8개 통과.
  - plan과 달라진 점: 새 ID 생성을 저장소 `new_id()`로, 잘못된 ID 판단은 저장소 `soft_delete`에 맡김(서비스가 bson을 모르게). plan.md 반영.
  - 독립 리뷰 반영: 가짜 저장소의 soft delete가 실제처럼 `deleted_at`·`updated_at`을 기록, 슬롯 충돌 뒤 이름 중복 테스트 추가, 서비스 인자 타입을 `UserId`·`JobName`으로.
- ▶ 4단계 (병렬) T6, T7 시작 — 하나씩 진행한다.
- ✔ T6 완료 — `core/dependencies.py`, `main.py` lifespan, `tests/test_dependencies.py`, `tests/integration/test_main.py`, `backend/CLAUDE.md` 고유 모듈. 기본 66개, 통합 9개 통과.
  - 독립 리뷰 반영: 운영 MongoDB 클라이언트에 서버 대기 시간(`MONGODB_TIMEOUT_MS`, 기본 5초) 추가(README 환경 변수 표 갱신), CLAUDE.md 문장을 규칙 형태로.
- ✔ T7 완료 — `tests/integration/test_job_service.py`, 루트 README 통합 테스트 안내. 기본 66개, 통합 12개 통과(5회 연속).
  - 독립 리뷰 반영: 연결 풀이 빈 상태에서는 같은 이름 동시 생성이 사실상 순차로 돌아 경합 경로를 지나지 않았다(리뷰어가 실측). 풀을 데우고, 슬롯 충돌 횟수를 세어 경합이 실제로 일어났는지 단언한다. 동시 삭제는 성공 1개와 DB의 `is_deleted`·`deleted_at`까지 확인.
- ■ 4단계 완료 — 모든 작업 완료.
- 코드 리뷰(`/code-review`) 반영: lifespan의 저장소 조립을 `dependencies.build_job_repository`로, lifespan 통합 테스트 클라이언트에 2초 대기 시간. 문서: 슬롯이 비는 동시 상황의 `JOB_LIMIT_EXCEEDED` 허용(spec), `resources`는 통째로만 읽고 쓴다(spec·`backend/CLAUDE.md`), 토큰 전 공개 금지(roadmap).

## spec과 달라진 점
- 코드 리뷰: 동시 요청 표에 "생성 도중 슬롯이 비는 경우 `JOB_LIMIT_EXCEEDED` 허용" 추가, `resources` 필드에 통째로만 읽고 쓰는 규칙 추가.
- T4: 동시 요청 표에 "마지막 빈 슬롯을 두고 이름까지 겹치면 `JOB_LIMIT_EXCEEDED`일 수 있다"를 추가(MongoDB가 슬롯 충돌만 알려 줌).
- T2: Pod 보안 설정에 `automountServiceAccountToken: false` 추가(독립 리뷰 제안, 사용자 확인). spec.md에 반영.

## 완료 체크리스트
- [x] `uv run ruff check .`, `uv run ruff format .` 통과
- [x] 레이어 규칙·`ErrorEnum` 에러 표현 준수
- [x] 정상·에러 케이스 확인: 서비스 테스트, 통합 테스트(`uv run pytest -m integration`)
- [x] `uv run pytest` 통과(비즈니스 규칙마다 테스트 존재)
- [x] `backend/CLAUDE.md` 고유 모듈, 루트 README 갱신(라우터가 없어 API 표·`/redoc` 확인은 해당 없음)
- [x] task.md 체크리스트 모두 완료

## 메모
- T7 README: 통합 테스트는 반드시 `uv run pytest -m integration`(경로만 주면 모두 제외됨).
- 저장된 매니페스트는 `replicas: 1` 고정이다. operator가 중지를 별도 scale로 하면 다음 apply가 replicas를 되돌리거나 필드 소유 충돌이 날 수 있다. `component-operator-reconcile` PLAN에서 "apply 직전에 desired_state로 replicas를 덮어쓴다" 등으로 정한다(roadmap 비고에 적음).
- 밀리초 맞춤은 `core/clock.truncate_to_millis` 한 곳에서만 한다. operator가 외부 시각(Ready 등)을 저장할 때도 이 함수를 쓴다. T6에서 `backend/CLAUDE.md` 고유 모듈에 적는다.
- 통합 테스트용 MongoDB: `docker run -d --name k8s-lab-mongo -p 127.0.0.1:27017:27017 mongo:8`
