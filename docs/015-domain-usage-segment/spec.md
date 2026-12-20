# Domain: usage_segment

- **설명**: workspace가 실제로 쓸 수 있었던 시간 한 덩이(사용 구간)를 PostgreSQL에 남긴다. operator(`component-metering`)가 열고, 마지막 확인 시각을 갱신하고, 닫는다. 날짜별 집계(`component-billing-daily`)가 닫힌 구간을 읽는다. API는 이 테이블에 쓰지 않는다.

## 모델 (PostgreSQL `usage_segments`)
| 컬럼 | 타입 | 설명(형식·제약, 누가 값을 정하는지) |
|---|---|---|
| `id` | `BIGINT` identity | 기본 키 `pk_usage_segments`. DB가 정한다. 집계가 구간을 가리킬 때 쓴다 |
| `workspace_uid` | `VARCHAR(36)` | CR uid(UUID 문자열). 구간과 workspace를 잇는 키. operator가 정한다 |
| `owner_id` | `VARCHAR(58)` | 유저 ID(`users.id`와 같은 길이). 외래 키는 두지 않는다(아래 "외래 키를 두지 않는 이유") |
| `workspace_name` | `VARCHAR(30)` | 열 때의 workspace 이름. 기록용. 이름은 다시 쓸 수 있으므로 키로 쓰지 않는다 |
| `size` | `VARCHAR(16)` | 열 때의 크기 프리셋. CHECK로 `WorkspaceSize` 값만 |
| `unit_price` | `INTEGER` | 열 때의 단가(원/시간). 저장소가 `size`로 `UNIT_PRICES`에서 정한다. CHECK `>= 0` |
| `started_at` | `TIMESTAMPTZ(3)` | 시작 시각. operator가 준 값을 마지막 끝 시각 이상으로 당겨 올린 값 |
| `last_seen_at` | `TIMESTAMPTZ(3)` | 마지막으로 Ready를 본 시각. 비지 않는다. 열 때 관찰 시각, 이후 뒤로 가지 않게 갱신. CHECK `>= started_at` |
| `ended_at` | `TIMESTAMPTZ(3)`, null | 끝 시각. 열린 구간은 null. CHECK `>= started_at` |
| `end_reason` | `VARCHAR(16)`, null | 끝 사유. CHECK로 `UsageEndReason` 값만 |
| `closed_at` | `TIMESTAMPTZ(3)`, null | 닫기를 기록한 DB 시각(잠금을 얻은 뒤의 `clock_timestamp()`). 집계가 새로 닫힌 구간을 찾는 기준 |

### 제약과 인덱스
| 이름 | 종류 | 지키는 것 |
|---|---|---|
| `pk_usage_segments` | 기본 키 | `id` |
| `uq_usage_segments_open` | 부분 유니크 인덱스 `(workspace_uid) WHERE ended_at IS NULL` | 열린 구간은 workspace당 하나 |
| `ex_usage_segments_no_overlap` | 배타 제약 `USING gist (workspace_uid WITH =, tstzrange(started_at, ended_at, '[)') WITH &&)` | 같은 workspace의 구간끼리 시간이 겹치지 않음. 열린 구간은 끝이 무한대다 |
| `ck_usage_segments_closed_together` | CHECK | `ended_at`·`end_reason`·`closed_at`은 셋 다 있거나 셋 다 없음 |
| `ck_usage_segments_ended_after_start` | CHECK | `ended_at >= started_at` |
| `ck_usage_segments_seen_after_start` | CHECK | `last_seen_at >= started_at` |
| `ck_usage_segments_end_reason` | CHECK | `end_reason`이 `UsageEndReason` 값 중 하나 |
| `ck_usage_segments_size` | CHECK | `size`가 `WorkspaceSize` 값 중 하나 |
| `ck_usage_segments_unit_price` | CHECK | `unit_price >= 0` |
| `ix_usage_segments_workspace_uid` | 인덱스 `(workspace_uid, ended_at)` | 마지막 끝 시각 조회 |
| `ix_usage_segments_closed_at` | 인덱스 `(closed_at)` | 집계가 새로 닫힌 구간을 찾음 |

- **배타 제약에는 확장 `btree_gist`가 필요하다**: 문자열 `=`를 gist에서 쓰기 위해서다. 마이그레이션 `0002`가 `CREATE EXTENSION IF NOT EXISTS`로 켠다. PostgreSQL 13부터 trusted 확장이라 DB에 CREATE 권한이 있는 유저(DB 소유자)면 superuser가 아니어도 된다. 로컬 계정은 superuser라 이 조건은 시험하지 못했다. 배포 DB 계정이 그 DB의 소유자여야 한다는 것을 배포에 넘긴다. downgrade는 테이블만 지우고 확장은 남긴다(다른 객체가 쓸 수 있다).
- 시작과 끝이 같은 구간은 빈 범위라 겹침 검사에서 빠진다(실험 확인). 당겨 올린 시작이나 끝 보정으로만 생기고 금액은 0이다.
- **부분 유니크와 배타 제약을 함께 둔다**: 열린 구간 둘은 배타 제약도 막지만, 부분 유니크 위반은 "이미 열림"으로 구분해 처리할 수 있다.
- **외래 키를 두지 않는 이유**: 과금 기록은 유저와 따로 남아야 한다. 탈퇴 기능은 없지만, 유저를 지울 때 과금 기록이 함께 지워지거나 삭제가 막히면 안 된다.
- **Alembic 비교가 보지 못하는 것**: CHECK, 부분 인덱스의 WHERE, 배타 제약의 식은 `compare_metadata`가 비교하지 않는다(Alembic 1.20.1 실험: 바꿔도 차이 없음). 그래서 통합 테스트가 마이그레이션 뒤 `pg_get_constraintdef`·`pg_indexes.indexdef`를 기대 문자열과 비교한다. CHECK 값 목록은 enum에서 만든 기대값과 비교한다. `db_tables.py`는 enum에서 만들고, 마이그레이션은 값을 직접 적는다(마이그레이션은 `db_tables`를 import하지 않는다).

### 값 목록과 단가 (`models/usage_segment_models.py`)
| 이름 | 값 |
|---|---|
| `UsageEndReason` | `stopped`, `idle`, `deleted`, `failed`, `interrupted` |
| `UNIT_PRICES` | small 100, medium 200, large 400 (원/시간) |

- 모든 `WorkspaceSize`에 단가가 있어야 한다(단위 테스트). 크기를 추가하면 단가와 CHECK(마이그레이션)를 함께 늘린다.
- 모델 `UsageSegment`(Pydantic, frozen): 위 컬럼 전부. 시각은 UTC.

## 상태
| 상태 | 조건 |
|---|---|
| 열림 | `ended_at`·`end_reason`·`closed_at`이 없음 |
| 닫힘 | 셋 다 있음 |

- 전이는 열림 → 닫힘뿐이다. 닫힌 구간은 다시 열지 않는다. 다시 쓸 수 있게 되면 새 구간을 연다.

## 비즈니스 규칙
- **열린 구간은 workspace당 하나, 구간끼리 겹치지 않음**: DB 제약이 지킨다. 저장소는 같은 workspace의 열기·닫기를 트랜잭션 잠금(`pg_advisory_xact_lock(hashtextextended(workspace_uid, 0))`)으로 직렬화해, 당겨 올리기가 경합에서 빠지지 않게 한다. 잠금은 트랜잭션이 끝나면 풀린다. 해시가 겹쳐 다른 workspace끼리 기다리는 일은 정확성에 영향이 없다.
- **잠금은 별도 문장으로 먼저 건다**: READ COMMITTED는 문장마다 스냅샷을 새로 잡는다. 잠금을 조회와 한 문장으로 합치면, 기다리는 동안 다른 트랜잭션이 커밋한 끝 시각을 보지 못한다.
- **겹침 방지(당겨 올리기)**: 시작 시각이 그 workspace의 마지막 끝 시각보다 이르면 끝 시각으로 올린다.
- **닫기는 멱등**: 열린 구간이 없으면 아무것도 바꾸지 않는다. 처음 닫은 값이 남는다.
- **끝 시각 보정**: 끝 시각이 시작보다 이르면 시작 시각으로 둔다(시작은 노드 시계, 끝은 operator 시계).
- **마지막 확인 시각은 뒤로 가지 않음**: 갱신은 `GREATEST(기존, 새 값)`이다.
- **시각**: 저장소가 받는 시각은 UTC로 바꾸고 밀리초로 자른다(`truncate_to_millis`). `closed_at`은 잠금을 얻은 뒤의 DB `clock_timestamp()`를 밀리초로 자른 값이다. `now()`는 트랜잭션 시작 시각이라, 잠금을 기다린 닫기가 더 이른 `closed_at`으로 더 늦게 커밋될 수 있다.
- **단가 스냅샷**: 열 때 `UNIT_PRICES[size]`를 넣는다. 이후 상수를 바꿔도 기존 행은 그대로다.

## 비즈니스 로직 (`repository/usage_segment_repository.py`)
메서드마다 트랜잭션 하나다. 열기·닫기는 그 안에서 먼저 workspace 잠금을 건다.

- **`open(*, workspace_uid, owner_id, workspace_name, size, started_at, observed_at) → UsageSegment`**
  1. 잠금을 건다.
  2. 열린 구간이 있으면 그대로 돌려준다(새로 열지 않음).
  3. 시작 = `max(started_at, 그 workspace의 마지막 ended_at)`, 마지막 확인 = `max(observed_at, 시작)`.
  4. 단가 = `UNIT_PRICES[size]`로 삽입하고 삽입한 행을 돌려준다.
- **`touch(*, workspace_uid, seen_at) → bool`**: 열린 구간의 `last_seen_at`을 `GREATEST(last_seen_at, seen_at)`로 갱신한다. 열린 구간이 없으면 False. 잠금은 걸지 않는다(한 행 UPDATE라 원자적이다).
- **`close(*, workspace_uid, reason, ended_at) → UsageSegment | None`**
  1. 잠금을 건다.
  2. 열린 구간이 없으면 None(멱등).
  3. 끝 = `ended_at`이 None이면 그 구간의 `last_seen_at`, 아니면 `GREATEST(ended_at, started_at)`. `closed_at` = DB `clock_timestamp()`.
  4. 닫은 행을 돌려준다.
  - `ended_at=None`은 "끝을 모름"이다. 같은 UPDATE 문 안에서 `last_seen_at`을 읽어, 읽고 닫는 사이에 갱신이 끼지 않는다.
- **`get_open(workspace_uid) → UsageSegment | None`**: 열린 구간.
- **`list_open() → list[UsageSegment]`**: 열린 구간 전체(`started_at` 오름차순). CR이 사라진 구간을 찾을 때 쓴다. 열린 구간은 실행 중인 workspace 수만큼이라 페이지를 나누지 않는다.

## 에러 케이스
API가 없어 `ErrorEnum`은 없다. 저장소는 아래처럼 처리하고, 그 밖의 DB 오류는 그대로 올린다(호출하는 쪽이 다음 반영에서 다시 한다).

| 상황 | 처리 |
|---|---|
| `open`에서 부분 유니크 위반(잠금이 있어 정상 흐름에서는 나지 않음) | 다시 조회해 열린 구간을 돌려준다 |
| `open`에서 배타 제약 위반 | 그대로 올린다. 잠금과 당겨 올리기가 있으므로 나면 버그다 |
| 모르는 `size`(enum이 아닌 값) | 타입이 `WorkspaceSize`라 호출 전에 막힌다. 단가가 없으면 `KeyError`(테스트가 막는다) |
| 시간대 없는 시각(`started_at`·`observed_at`·`seen_at`·`ended_at`) | 트랜잭션을 열기 전에 `ValueError`. 어느 순간인지 모르므로 추정하지 않는다(쿠버네티스 시각은 모두 시간대가 있다) |
| DB 연결 실패·타임아웃 | 그대로 올린다(`DATABASE_STATEMENT_TIMEOUT_MS`) |

## 의존 리소스
- PostgreSQL `usage_segments`, 확장 `btree_gist`(마이그레이션 `0002`)
- `models/workspace_models.py`의 `WorkspaceSize`, `core/clock.py`의 `truncate_to_millis`
- `core/db/postgres.py`의 엔진(API와 같은 `DATABASE_URL`)

## 테스트 범위
| 확인할 것 | 어디서 |
|---|---|
| 모든 크기에 단가, `UsageSegment` 모델 | 단위 |
| 열기(새로·이미 열림), 당겨 올리기, 마지막 확인 보정, `touch`가 뒤로 가지 않음, 닫기(값 지정·`None`·끝 < 시작 보정·반복), 조회, 시각 밀리초·UTC | 통합(PostgreSQL, `@pytest.mark.integration`) |
| 동시 열기 N개 → 열린 구간 하나, 닫기와 열기 동시 → 겹침 없음 | 통합 |
| 제약 위반 행을 직접 넣으면 거절(셋 중 일부만, 끝 < 시작, 겹침, 모르는 사유·크기, 음수 단가) | 통합 |
| CHECK 값 목록 = enum, 배타 제약·부분 유니크 인덱스 정의 = 기대 문자열, 스키마 = `db_tables`, 내렸다 올리기 | 통합(`test_migrations.py`) |

- 통합 테스트 fixture(`tests/integration/conftest.py`)가 테스트마다 `usage_segments`도 비우도록 바꾼다.

## 다른 기능에 넘기는 규칙
| 기능 | 지켜야 할 것 |
|---|---|
| `component-metering` | 시작 시각은 Pod Ready 전환 시각, `observed_at`은 관찰 시각을 넘긴다. 끝을 모르면 `close(ended_at=None)`. 열 때 당겨 올린 시작은 돌려받은 행에서 본다. DB 오류는 반영을 막지 않게 잡는다 |
| `component-billing-daily` | (017에서 바뀜, 아래 변경 섹션) 새로 닫힌 구간은 `closed_at`으로 찾는다(`ended_at`은 과거 값이 들어온다). 커밋 순서와 `closed_at` 순서가 조금 어긋날 수 있으므로 워터마크에 여유를 두고 다시 계산한다(집계는 멱등). 금액은 `unit_price × 초 / 3600`을 `Decimal`로 계산한다. 열린 구간은 집계하지 않는다 |
| `component-idle-stop` | 먼저 `idle`로 닫고 `desiredState`를 바꾸면 그 사이 옛 spec으로 돌던 반영이 구간을 다시 열 수 있다. 중지 사유를 `desiredState`와 같은 patch에 남겨 metering이 `Stopped`를 닫을 때 쓰게 하는 방법을 idle-stop에서 정한다(`docs/016-component-metering/spec.md`) |
| 배포 | DB 계정이 그 DB의 소유자(CREATE 권한)여야 마이그레이션이 `btree_gist`를 켠다 |

## 변경: component-metering (016)
`open`의 규칙을 바꾼다(`docs/016-component-metering/spec.md` "열기 규칙").
- 이 uid에 `deleted`로 닫힌 구간이 있으면 열지 않고 None을 돌려준다(반환 타입 `UsageSegment | None`).
- 시작이 마지막 끝 시각보다 이르면 마지막 끝이 아니라 `max(관찰 시각, 마지막 끝)`으로 둔다. 마지막 끝으로 당겨 올리면 `Failed`로 닫은 구간이 회복할 때 Failed 기간이 다시 청구된다.

## 변경: component-billing-daily (017)
집계 방식이 바뀌어 다음을 고친다(`docs/017-component-billing-daily/spec.md` "`usage_segments` 변경").
- 컬럼 `aggregated_at`(`TIMESTAMPTZ(3)`, null)을 더한다. 집계가 닫힌 구간을 반영한 DB 시각이고 집계만 쓴다. CHECK `ck_usage_segments_aggregated_closed`로 닫힌 구간에만 둔다.
- 새로 닫힌 구간은 `closed_at`이 아니라 `aggregated_at IS NULL`로 찾는다(부분 인덱스 `ix_usage_segments_unaggregated`). 워터마크 여유보다 늦은 커밋도 놓치지 않는다. 그래서 `ix_usage_segments_closed_at`을 지운다. `closed_at` 컬럼은 기록용으로 남긴다.
- 열린 구간도 마지막 확인 시각까지 잠정으로 집계한다(`CLAUDE.md` "과금").
- 금액은 `Decimal` 계산이 아니라 정수 `단가 × 밀리초` 합으로 저장한다(`CLAUDE.md` "과금").
