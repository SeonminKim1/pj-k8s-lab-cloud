# TASK: component-metering

## 실행 흐름
1. (병렬) T1, T2
2. (순차) T3
3. (순차) T4
4. (병렬) T5, T6
5. (순차) T7
6. (순차) T8

- 새 `ErrorEnum`과 라우터가 없어 스택 기본 순서의 에러·라우터 작업은 없다. 진입점은 operator(T4, T6)다.
- 병렬 묶음은 서로의 코드를 쓰지 않는다는 뜻이다. 진행은 하나씩 한다(작업 확인).
- 작업마다 끝나면 `uv run pytest`가 통과해야 한다. 그래서 생성자를 바꾸는 작업은 그 생성자를 부르는 조립(`dependencies.py`·`operators/main.py`)도 함께 고친다.
- 이슈 트래커가 설정돼 있지 않아 이슈는 만들지 않는다.

## 작업
- [x] T1 [component-metering] models·core 기반: `Workspace.deletion_timestamp`, `PodState.ready_changed_at`·`created_at`과 `_pod_state` 파싱(새 필드는 모두 기본값 None), `operator_settings.py`의 `usage_sweep_interval_s`(`OPERATOR_USAGE_SWEEP_INTERVAL_S`, 기본 300, 반영 주기 × 2 미만이면 시작 실패. dataclass 필드는 기본값을 둬 설정을 직접 만드는 기존 테스트를 고치지 않는다), `core/db/postgres.py`의 `is_transient_db_error`. 테스트: `test_workspace_models.py`, `test_k8s_service.py`, `test_operator_settings.py`, `test_postgres.py` — 선행: 없음
- [x] T2 [component-metering] repository: `usage_segment_repository.open`을 SPEC "열기 규칙"으로 바꿈(`deleted`면 None, 마지막 끝 이전 시작은 `max(관찰 시각, 마지막 끝)`, 반환 `UsageSegment | None`). `open`을 부르는 곳은 아직 `src/`에 없다. 통합 테스트: 기존 당겨 올리기 테스트를 새 규칙으로 고침, `deleted` 뒤 열지 않음, 삭제 닫기와 겹친 열기(닫기 먼저·열기 먼저) — 선행: 없음
- [x] T3 [component-metering] service: `workspace_metering_service.py`(`record`·`close_deleted`·`sweep`, Ready 시작·끝 시각 순수 함수), `fakes.py`의 `FakeUsageSegmentRepository`. 단위 테스트 `test_workspace_metering_service.py`: 반영 끝 표·끝 시각 표의 행마다, Ready 시각 None, 나중에 생긴 Pod는 증거가 아님, `tenant_found=False`, 훑기(오래된 것만, CR 없음·uid 다름만 닫음, 하나 실패해도 계속) — 선행: T1, T2
- [x] T4 [component-metering] 반영 연결과 operator의 DB 연결: `workspace_reconcile_service.py`(생성자에 `metering`, status 쓴 뒤 `record`, DB 오류 잡아 `PENDING`과 로그 수준, `cleanup` 끝에 `close_deleted`·실패 시 올림), `workspace_handlers.py`(삭제 중 DB 일시 오류는 경고), `dependencies.py`(`build_usage_segment_repository`, `build_workspace_metering_service`, 반영 서비스가 엔진을 받음), `operators/main.py`(엔진 생성·연결 확인·실패 시 dispose 후 `PermanentError`, cleanup에서 dispose). 테스트: `test_workspace_reconcile_service.py`(서비스를 직접 만드는 곳 수정, GONE이면 안 부름, DB 오류에도 status를 쓰고 `PENDING`, 삭제 닫기 실패는 올림), `test_workspace_handlers.py`, `test_dependencies.py` — 선행: T3
- [x] T5 [component-metering] 클러스터 테스트 DB: 테스트 DB 준비를 `integration/conftest.py`에서 공용 모듈로 옮김. `k8s/conftest.py`의 `operator_process`가 DB 준비에 의존하고 `DATABASE_URL`=테스트 DB를 넘김. 기존 `tests/k8s/` 전체와 `-m integration` 통과 확인(T4부터 operator가 DB 없이 뜨지 않는다) — 선행: T4
- [x] T6 [component-metering] 고아 구간 훑기 진입점: `operators/usage_handlers.py`(`run_usage_sweep`: 바로 한 번, 그 뒤 주기마다. 실패는 경고 후 다음 주기), `operators/main.py`(startup에서 태스크 시작, cleanup에서 취소·대기). 테스트: `test_usage_handlers.py` — 선행: T4
- [x] T7 [component-metering] metering 클러스터 테스트 `k8s/test_workspace_metering.py`: PRD 완료 기준 여섯 가지와 `Failed` 회복(행은 CR uid로 거름), 잘못된 `DATABASE_URL`이면 operator가 끝남 — 선행: T5, T6
- [x] T8 [component-metering] 문서: `backend/CLAUDE.md` 고유 모듈(metering 서비스, `usage_handlers.py`, `is_transient_db_error`, 저장소 `open` 규칙, operator의 DB 연결, 클러스터 테스트의 DB), `README.md`(환경 변수, 클러스터 테스트에 PostgreSQL 필요), `docs/design-notes.md`와 "한눈에 보기", `docs/roadmap.md`, `implement.md` 완료 체크리스트 — 선행: T7
