# PLAN: component-metering

## 변경 파일
경로는 `backend/` 기준이다.

### `src/models/`
- `workspace_models.py`: `Workspace`에 `deletion_timestamp: AwareDatetime | None`(CR `metadata.deletionTimestamp`)을 더한다. 삭제 닫기의 끝 시각이다. `deleting`은 그대로 둔다(기존 호출이 많다).

### `src/repository/`
- `usage_segment_repository.py`: `open`을 SPEC "열기 규칙"대로 바꾼다. 반환 타입은 `UsageSegment | None`이다.
  - 잠금 안에서 이 uid에 `deleted`로 닫힌 구간이 있으면 None을 돌려준다.
  - 시작이 마지막 끝보다 이르면 `max(관찰 시각, 마지막 끝)`으로 둔다.
  - 그 밖(이미 열림, 유니크 위반 처리)은 지금과 같다.

### `src/services/`
- `k8s_service.py`: `PodState`에 `ready_changed_at`(조건 `Ready`의 `lastTransitionTime`)과 `created_at`(`creationTimestamp`)을 더하고 `_pod_state`에서 채운다.
- `workspace_metering_service.py` (새 파일): `WorkspaceMeteringService`. 생성자로 `UsageSegmentRepository`, `WorkspaceRepository`, `Clock`, `OperatorSettings`를 받는다.
  - `record(*, workspace, previous_phase, phase, tenant_found, pods, now)`: SPEC "반영 끝" 표와 "끝 시각" 표. `tenant_found`는 관찰의 값이다. Pod가 비어 있는 것만으로는 "Pod를 관찰하지 않음(`tenant_not_found`)"과 "Pod가 사라짐"을 가를 수 없어 따로 받는다. DB 오류는 잡지 않는다(부르는 쪽이 가른다).
  - `close_deleted(workspace)`: `deleted`로 닫는다. 끝은 `workspace.deletion_timestamp`.
  - `sweep()`: SPEC "고아 구간 훑기". 구간 하나의 실패는 잡아 경고 로그를 남기고 계속한다.
  - Ready 시작과 끝 시각 계산은 모듈 안의 순수 함수로 둔다(표의 행마다 단위 테스트).
- `workspace_reconcile_service.py`:
  - 생성자에 `metering: WorkspaceMeteringService`를 더한다.
  - `_record`가 status를 쓴 뒤(`GONE`이 아닐 때) `metering.record`를 부른다. 이전 phase는 `workspace.status.phase`, Pod는 관찰의 Pod 중 `terminating`이 아닌 것, 지금은 `compute_status`에 넘긴 값과 같은 하나를 쓴다.
  - `metering.record`의 예외는 `_record`가 잡는다. `is_transient_db_error`면 경고, 아니면 스택을 담은 에러 로그를 남기고 `PENDING`을 돌려준다. 취소(`CancelledError`)는 잡지 않는다(`Exception`만).
  - `cleanup`이 True를 돌려주기 직전에 `metering.close_deleted`를 부른다. 예외는 그대로 올린다.

### `src/operators/`
- `main.py` startup: DB 엔진을 만들고 `check_connection`으로 확인한다. 실패하면 엔진을 `dispose`하고 `kopf.PermanentError`로 올려 operator를 끝낸다(그냥 올리면 kopf가 startup handler를 계속 재시도한다). 엔진은 memo에 두고 cleanup에서 `dispose`한다. 훑기 태스크를 띄운다(cleanup에서 취소하고 기다린다). SPEC의 "startup에서 한 번"은 이 태스크의 첫 회차다(바로 돈다). startup handler 안에서 훑지 않는다: 실패가 startup 밖으로 나가면 kopf가 startup을 다시 돌린다.
- `usage_handlers.py` (새 파일): 훑기 반복(`run_usage_sweep`: 훑기 → `OPERATOR_USAGE_SWEEP_INTERVAL_S` 기다림). 판단은 서비스에 있고 여기는 반복·로그만 둔다. `list_open` 실패처럼 훑기 전체가 실패하면 경고 로그를 남기고 다음 주기에 다시 한다.
- `workspace_handlers.py`: `cleanup_workspace`의 로그 수준 판정에 `is_transient_db_error`를 더한다(DB 장애 중 삭제가 매 재시도마다 스택을 남기지 않게).

### `src/core/`
- `db/postgres.py`: `is_transient_db_error(error)`(`OperationalError`·`InterfaceError`면 True)를 둔다. DB 예외의 분류 기준은 여기 하나다.
- `operator_settings.py`: `usage_sweep_interval_s`(`OPERATOR_USAGE_SWEEP_INTERVAL_S`, 기본 300). `reconcile_interval_s × 2` 미만이면 `RuntimeError`.
- `dependencies.py`: `build_usage_segment_repository(engine)`, `build_workspace_metering_service(engine, api_client, settings)`. `build_workspace_reconcile_service`가 엔진을 받아 metering을 넣는다.

### `tests/`
| 파일 | 내용 |
|---|---|
| `test_workspace_metering_service.py` (새) | 반영 끝 표·끝 시각 표의 행마다, Ready 시각 None, 나중에 생긴 Pod는 증거가 아님, 훑기(오래된 것만, CR 없음·uid 다름만, 하나 실패해도 계속) |
| `test_workspace_reconcile_service.py` | 반영 끝에 metering을 부름(GONE이면 안 부름), DB 오류에도 status를 쓰고 `PENDING`, 삭제 닫기 실패는 올림 |
| `test_workspace_handlers.py` | 삭제 중 DB 일시 오류는 경고 로그 |
| `test_usage_handlers.py` (새) | 훑기 반복: 실패해도 다음 주기에 다시 함 |
| `test_k8s_service.py` | `ready_changed_at`·`created_at` 파싱 |
| `test_operator_settings.py` | 훑기 주기 기본값·검증 |
| `test_dependencies.py` | 조립 |
| `fakes.py` | `FakeUsageSegmentRepository` |
| `integration/test_usage_segment_repository.py`, `_concurrency.py` | 열기 규칙 두 가지, 삭제 닫기와 겹친 열기 |
| `k8s/test_workspace_metering.py` (새) | PRD 완료 기준 여섯 가지와 `Failed` 회복 |
| `k8s/conftest.py` | operator 하위 프로세스에 `DATABASE_URL`=테스트 DB를 넘긴다. 테스트 DB 준비(스키마·`alembic upgrade head`)는 `integration/conftest.py`의 것을 공용 모듈로 옮겨 함께 쓴다. `operator_process`가 DB 준비 fixture에 의존해 operator보다 먼저 스키마를 만든다(준비가 `DROP SCHEMA`를 하므로) |

### 문서
- `backend/CLAUDE.md` 고유 모듈: `workspace_metering_service.py`, `usage_handlers.py`, `is_transient_db_error`, 저장소 `open`의 바뀐 규칙, operator가 DB에 붙음.
- `README.md`: 환경 변수 `OPERATOR_USAGE_SWEEP_INTERVAL_S`, `DATABASE_URL` 설명에 operator 추가, 클러스터 테스트에 PostgreSQL이 필요함.
- `docs/015-domain-usage-segment/spec.md`: "변경: component-metering (016)" 섹션(이미 작성).
- `docs/design-notes.md`, `docs/roadmap.md`.

## 데이터 변경
- 테이블·컬럼·인덱스·제약 변경 없음. 마이그레이션 없음.
- `open`의 동작만 바뀐다. 기존 행에는 영향이 없다(아직 쓰는 곳이 없다).

## 외부 의존성
- 새 패키지 없음. operator가 PostgreSQL에 처음 붙는다(같은 `DATABASE_URL`).

## 설계 결정
| 결정 | 버린 대안 | 이유 |
|---|---|---|
| metering 호출을 `_record` 안, status를 쓴 뒤에 둔다 | daemon handler에서 부름 | 이전 phase·Pod·같은 `now`가 반영 안에만 있다. handler에 넘기려면 반환값이 커진다 |
| DB 오류를 `_record`가 잡아 `PENDING` | 예외를 올려 handler가 처리 | 올리면 반영 결과(SETTLED 주기)가 사라지고 status 쓰기가 실패처럼 로그에 남는다. PRD "과금 기록 실패가 반영을 막지 않는다" |
| 훑기는 startup이 띄운 asyncio 태스크 하나 | kopf timer | kopf timer는 객체마다 돈다. CR이 없는 구간을 찾아야 하므로 객체와 상관없는 반복이 필요하다 |
| 끝 시각·Ready 시작 계산을 순수 함수로 | 서비스 메서드 안에 둠 | 표의 행이 많아 입력만 바꿔 테스트하기 쉽다 |
| `is_transient_db_error`를 `core/db/postgres.py`에 | `k8s_service.is_transient_error`에 합침 | 쿠버네티스 분류 함수에 DB 의존을 넣지 않는다 |

## 리스크 / 확인할 것
- **모든 클러스터 테스트에 PostgreSQL이 필요해진다**: operator가 시작 때 DB를 확인하기 때문이다. 기존 `tests/k8s/` 모듈도 operator를 띄우므로 테스트 DB가 있어야 돈다. README 테스트 절에 적는다.
- **kopf startup 실패 동작**: 일반 예외는 kopf가 재시도한다(`run_activity`가 handler가 끝날 때까지 돈다). `PermanentError`로 끝나는지 구현 때 단위 테스트가 아니라 클러스터 테스트(잘못된 `DATABASE_URL`로 띄우면 프로세스가 끝남)로 확인한다.
- **삭제와 겹친 반영**: `close_deleted` 뒤 열기를 저장소의 `deleted` 확인이 막는다. 통합 테스트로 두 순서(닫기 먼저, 열기 먼저)를 모두 본다.
- **테스트 DB는 세션 동안 하나다**: operator는 모듈마다 다시 뜨고 앞 모듈이 남긴 구간을 훑기가 닫는다. `test_workspace_metering.py`는 행을 CR uid로 걸러 본다.
- **`lastTransitionTime`은 초 단위**: 시작이 실제보다 최대 1초 이르다(PRD에서 받아들임). 클러스터 테스트에서 시작 시각을 비교할 때 초 단위로 본다.
- **operator의 DB 타임아웃**: `DATABASE_STATEMENT_TIMEOUT_MS`(기본 5초)가 operator에도 걸린다. 반영 한 번에 쿼리 2~3개라 충분하다.
