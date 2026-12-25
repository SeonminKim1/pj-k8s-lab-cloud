# PLAN: component-billing-daily

## 설계 결정

### 배치 한 번을 저장소 메서드 하나로 둔다
- 잠금 → 대상 읽기 → 다시 계산 → upsert·삭제 → 표시가 한 트랜잭션이어야 한다(SPEC "집계 한 번"). 저장소 규칙은 "메서드마다 트랜잭션 하나"이므로 배치 하나를 `DailyUsageRepository.aggregate_batch` 하나로 둔다.
- 판단(날짜 자르기, 날짜 범위)은 DB와 상관없는 순수 함수로 `models/daily_usage_models.py`에 둔다. 저장소는 `services/`를 import할 수 없기 때문이다. 잠금 안에서 정해야 하는 정합성 규칙을 저장소가 갖는 것은 `usage_segment_repository.py`(당겨 올리기, `deleted` 확인)와 같은 방식이다.
- 서비스(`DailyUsageService`)는 배치를 반복하고 결과를 모으는 일만 한다. operator 층(`billing_handlers.py`)은 주기·로그 수준만 정한다.
- **버린 대안**: 저장소가 연결을 받는 메서드(unit of work)를 열고 서비스가 트랜잭션을 조립하는 방식. 지금 저장소 어디에도 없는 모양이라 규칙이 하나 더 생긴다.

### `usage_segments`에 쓰는 곳이 둘이 된다
- `aggregated_at`은 `DailyUsageRepository`만 쓰고, 나머지 컬럼은 `UsageSegmentRepository`만 쓴다. 두 저장소의 모듈 설명과 `backend/CLAUDE.md`에 적는다.
- `UsageSegment` 모델에는 `aggregated_at`을 더하지 않는다. metering은 이 값을 보지 않는다. 행 변환(`_from_row`)은 전체 컬럼을 `UsageSegment.model_validate`에 넘기는데, 모델에 `extra` 설정이 없어 기본값(무시)이라 컬럼이 늘어도 그대로다.
- 순수 함수를 `models/`에 두는 것은 스택 규칙(`services/<대상>_<역할>.py`)의 예외다. `models/k8s_names.py`가 선례이고, `backend/CLAUDE.md` "레이어 규칙의 예외"에 한 줄 남긴다.

## 변경 파일
- `src/models/`:
  - `db_tables.py`: 주석 정리(`ix_usage_segments_workspace_uid` 위 "집계" 근거, "DB 정의의 기준은 `0002`" → `0002`·`0003`). `daily_usage` 테이블(기본 키, 인덱스, CHECK 둘). `usage_segments`에 `aggregated_at` 컬럼, CHECK `aggregated_closed`, 부분 인덱스 `ix_usage_segments_unaggregated`를 더하고 `ix_usage_segments_closed_at`을 지운다
  - `daily_usage_models.py`(새): 구간 입력 `UsageSpan`(id, workspace_uid, owner_id, workspace_name, unit_price, started_at, end_at, closed), 날짜 결과 `DailyUsage`(행), 배치 결과 `DailyUsageBatch`(반영한 닫힌 구간 수, 다시 계산한 workspace 수, 쓴 행 수, 지운 행 수). 순수 함수 `split_by_utc_day`(구간 → 날짜별 ms·price_ms), `recompute_range`(SPEC "날짜 범위"), `sum_days`(구간 목록 + 범위 → 날짜별 `DailyUsage`). 시간대 없는 시각은 `ValueError`
- `src/repository/`:
  - `daily_usage_repository.py`(새): `aggregate_batch(*, batch_size) -> DailyUsageBatch | None`(잠금을 못 얻으면 None). 순서는 SPEC 1~7단계 그대로다. 잠금은 `pg_try_advisory_xact_lock(<상수 int4>, <상수 int4>)`를 첫 문장으로 따로 실행한다(키 상수는 이 모듈에, workspace 잠금과 키 공간이 다르다). 열린 구간은 닫힌 구간이 배치 크기보다 적을 때만 읽는다. workspace마다 범위 안 구간 조회 → upsert(`ON CONFLICT (workspace_uid, usage_date) DO UPDATE`) → 결과 없는 날짜 삭제. 마지막에 닫힌 대상의 `aggregated_at = date_trunc('milliseconds', clock_timestamp())`. 읽은 시각은 UTC로 바꾼다
  - `usage_segment_repository.py`: 모듈 설명에 "`aggregated_at`은 집계 저장소가 쓴다" 한 줄, 마이그레이션 참조를 `0002`·`0003`으로
- `src/services/`:
  - `daily_usage_service.py`(새): `DailyUsageService(repository, batch_size=BATCH_SIZE).aggregate() -> DailyUsageBatch | None`. 배치를 반복하고(`BATCH_SIZE` = 500, 반영한 닫힌 구간이 배치 크기보다 적으면 끝) 합친 결과를 돌려준다. 첫 배치에서 잠금을 못 얻으면 None, 중간 배치에서 못 얻으면(다른 operator가 끼어듦) 앞 배치까지 합친 결과를 돌려주고 끝낸다. 중간 배치 실패는 올린다(앞 배치는 이미 커밋됨)
- `src/core/`:
  - `operator_settings.py`: `billing_interval_s`(`OPERATOR_BILLING_INTERVAL_S`, 기본 300, 양수)
  - `dependencies.py`: `build_daily_usage_service(engine)`
- `src/operators/`:
  - `billing_handlers.py`(새): `run_daily_usage_aggregation(*, service, interval_s)`. `run_usage_sweep`과 같은 모양이다(첫 회차 바로, 일시적 오류는 경고·그 밖은 스택 에러 로그, 취소는 잡지 않음). 잠금을 못 얻으면 디버그 로그
  - `main.py`: startup 마지막에 집계 태스크를 띄운다. 백그라운드 태스크는 memo의 목록 하나(`MEMO_BACKGROUND_TASKS`: 훑기, 집계)에 두고, cleanup이 모두 취소하고 기다린 뒤 엔진을 닫는다(`MEMO_USAGE_SWEEP`를 이 목록으로 바꾼다)
- `migrations/versions/0003_create_daily_usage.py`(새): 아래 "데이터 변경"
- `tests/`:
  - `test_daily_usage_models.py`(새): 자르기(하루 안, 자정 걸침, 여러 날, 자정에 끝남, 길이 0, 단가 섞임, 시간대 없음), 날짜 범위(닫힌 구간, 열린 구간의 기존 행 있음·없음, 기존 행이 끝보다 늦음)
  - `test_daily_usage_service.py`(새): 가짜 저장소로 배치 반복·끝 조건·None·결과 합산
  - `test_billing_handlers.py`(새): 반복, 실패 뒤 다음 주기, 로그 수준, 취소 전파
  - `test_operator_settings.py`: `OPERATOR_BILLING_INTERVAL_S` 기본값·양수 검증
  - `test_dependencies.py`: `build_daily_usage_service` 조립
  - `k8s/conftest.py`: 하위 프로세스에 넘기지 않는 operator 설정 목록(`_OPERATOR_ENV_NAMES`)에 `OPERATOR_BILLING_INTERVAL_S` 추가
  - `integration/test_usage_segment_concurrency.py`: `closed_at` 테스트의 근거 주석을 "집계가 `closed_at` 순서로 읽음"에서 "기록용 시각의 정확성"으로(테스트는 그대로)
  - `integration/test_daily_usage_repository.py`(새): PRD 완료 기준 전부와 SPEC 테스트 범위의 통합 항목(배치 경계, 고정 시드 임의 시나리오 포함). 밀린 구간은 저장소를 작은 `batch_size`로 여러 번 불러 확인한다(구간을 500개 넘게 만들지 않는다). "처음부터 다시 만든 것과 같다"는 `daily_usage`를 비우고 `aggregated_at`을 null로 돌려 다시 돌린 결과와 비교하는 헬퍼로 확인한다. 겹침은 다른 연결이 같은 잠금을 쥔 동안 None인지로, 읽은 뒤 커밋된 닫기는 집계 뒤 닫고 다시 돌려 확인한다
  - `integration/test_migrations.py`: 기존 `test_usage_segment_constraints`에 `ck_usage_segments_aggregated_closed`를 더하고, `test_usage_segment_indexes`에서 `ix_usage_segments_closed_at`을 빼고 `ix_usage_segments_unaggregated`를 더한다. `daily_usage`는 CHECK를 Alembic 비교가 보지 않으므로 기대 문자열 테스트 `test_daily_usage_constraints`·`_indexes`를 새로 만든다. 기존 `test_downgrade_and_upgrade`(base까지 내렸다 올림)가 0003을 지나므로, 다시 올린 뒤에도 위 기대값이 맞는지로 downgrade 정의도 확인된다
  - `integration/conftest.py`: `TRUNCATE`에 `daily_usage` 추가
- 문서: `backend/CLAUDE.md` 고유 모듈(새 모듈 넷, `db_tables.py`·`usage_segment_repository.py` 줄 수정), `README.md` 환경 변수 표(`OPERATOR_BILLING_INTERVAL_S`), `docs/design-notes.md`(집계 설계 고민·"한눈에 보기"), `docs/roadmap.md` 현재 상태

## 데이터 변경
마이그레이션 `0003`(`--rev-id 0003`):

| 대상 | 변경 |
|---|---|
| `daily_usage` 테이블 | 생성. 컬럼 `workspace_uid VARCHAR(36)`, `usage_date DATE`, `owner_id VARCHAR(58)`, `workspace_name VARCHAR(30)`, `usage_ms BIGINT`, `price_ms BIGINT`, 모두 NOT NULL |
| `daily_usage` 제약·인덱스 | `pk_daily_usage (workspace_uid, usage_date)`, `ix_daily_usage_owner_id_usage_date`, `ck_daily_usage_usage_ms`(`> 0`), `ck_daily_usage_price_ms`(`>= 0`) |
| `usage_segments.aggregated_at` | `TIMESTAMPTZ(3)` null 컬럼 추가. 기존 행은 null이라 첫 집계가 모두 반영한다(데이터 옮기기 없음) |
| `usage_segments` 제약·인덱스 | CHECK `ck_usage_segments_aggregated_closed` 추가, 부분 인덱스 `ix_usage_segments_unaggregated (id) WHERE ended_at IS NOT NULL AND aggregated_at IS NULL` 추가, `ix_usage_segments_closed_at` 삭제 |

- downgrade는 반대 순서다(`ix_usage_segments_closed_at`을 다시 만들고, 추가한 것을 지우고, `daily_usage`를 지운다).
- 마이그레이션은 `db_tables`를 import하지 않고 값을 직접 적는다. CHECK 이름은 `op.f()`로 감싼다(`backend/CLAUDE.md` `db_tables.py` 줄).
- null 컬럼 추가는 PostgreSQL 11부터 테이블을 다시 쓰지 않는다. 부분 인덱스 생성은 처음 한 번 닫힌 구간 전체를 훑는다(지금 행 수에서는 문제없다).

## 외부 의존성
- 없음(새 패키지 없음).

## 리스크 / 확인할 것
- **`date`·`timestamptz` 변환**: psycopg가 `DATE`를 `datetime.date`로, `TIMESTAMPTZ`를 세션 시간대의 aware datetime으로 돌려준다. 저장소가 읽은 시각을 UTC로 바꾸는지 통합 테스트로 확인한다.
- **밀리초 계산은 정수로만**: `timedelta // timedelta(milliseconds=1)`를 쓴다. 저장소가 밀리초로 맞춘 값이라 나머지가 없다. `total_seconds()`(float)는 쓰지 않는다.
- **배치당 쿼리 수**: workspace마다 범위 조회·upsert·삭제가 있어 배치 하나가 workspace 수에 비례한다. 문장 하나는 짧아 문장 타임아웃에는 걸리지 않는다. 밀린 구간이 많을 때만 느리고, 평소에는 열린 구간 수(실행 한도)만큼이다.
- **cleanup 순서**: 집계 태스크도 엔진을 닫기 전에 취소를 기다린다. 훑기와 같은 코드로 묶는다.

## 변경: 코드 리뷰 (workspace 잠금)
| 레이어 | 변경 |
|---|---|
| `repository/usage_segment_repository.py` | workspace 잠금 함수를 공개 이름 `lock_workspace`로 바꾼다(키 식을 한 곳에 둔다) |
| `repository/daily_usage_repository.py` | `aggregate_batch`: 대상 workspace를 고른 뒤 uid 순서로 `lock_workspace`, 잠금 안에서 그 workspace들의 대상 구간을 다시 읽어 계산·표시한다 |
| `tests/integration/test_daily_usage_repository.py` | 결정적 경합 테스트: 테스트 연결이 workspace 잠금을 쥐고 S1 닫기·S2 열기를 커밋 전 상태로 둔 채 집계를 띄운다. `pg_locks`로 집계가 기다리는 것을 확인하고 커밋한 뒤, 결과가 처음부터 다시 만든 결과와 같은지 본다(잠금을 빼면 집계가 기다리지 않아 실패) |
