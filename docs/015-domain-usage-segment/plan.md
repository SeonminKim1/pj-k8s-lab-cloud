# PLAN: domain-usage-segment

## 설계 결정
### 테이블 정의는 Core `Table` 하나에 모두 적는다
- `db_tables.py`의 `usage_segments`에 컬럼, CHECK, 부분 유니크 인덱스, 배타 제약을 모두 둔다. Alembic 비교가 보지 못하는 부분(CHECK, WHERE, 배타 제약의 식)도 정의에는 남겨, 코드만 보고 스키마를 알 수 있게 한다. 어긋남은 통합 테스트가 DB 정의 문자열로 잡는다(SPEC "Alembic 비교가 보지 못하는 것").
- 배타 제약은 `postgresql.ExcludeConstraint`로 쓴다. 식 요소 `func.tstzrange(started_at, ended_at, literal_column("'[)'"))`를 받아 기대한 DDL(`EXCLUDE USING gist (workspace_uid WITH =, tstzrange(started_at, ended_at, '[)') WITH &&)`)을 만드는 것을 PLAN 단계에서 확인했다.
- CHECK 값 목록은 enum에서 문자열을 만든다(`db_tables.py`). 마이그레이션은 같은 문자열을 직접 적는다.
- **이름 규칙**: `metadata`의 `ck` 규칙이 `ck_%(table_name)s_%(constraint_name)s`라 `CheckConstraint`에는 짧은 이름(`closed_together` 등)만 준다(전체 이름을 주면 접두사가 두 번 붙는다). 부분 유니크는 `Index`라 `ix` 규칙을 타므로 `uq_usage_segments_open`을 직접 주고, 배타 제약 `ex_usage_segments_no_overlap`도 직접 준다. 마이그레이션은 전체 이름을 적는다.

### 저장소는 Core 쿼리와 `text` 잠금
- 잠금은 `SELECT pg_advisory_xact_lock(hashtextextended(:uid, 0))`를 트랜잭션의 첫 문장으로 따로 실행한다.
- 열기는 "잠금 → 열린 구간 조회 → 마지막 끝 시각 조회 → 삽입(`RETURNING`)"이다. 닫기는 "잠금 → `UPDATE ... WHERE ended_at IS NULL RETURNING`"이다. 끝 시각은 SQL에서 정한다: `CASE WHEN :ended IS NULL THEN last_seen_at ELSE GREATEST(:ended, started_at) END`이고, `:ended`는 `CAST(:ended AS timestamptz)`로 타입을 정한다(NULL 바인드의 타입 추론을 믿지 않는다). `COALESCE(GREATEST(:ended, started_at), last_seen_at)`로 쓰면 안 된다. PostgreSQL의 `GREATEST`는 NULL을 무시해 `:ended`가 NULL일 때 `started_at`으로 닫힌다(끝을 모르는 구간이 0초가 된다). 통합 테스트가 `last_seen_at > started_at`인 구간으로 `ended_at=None` 닫기의 끝이 `last_seen_at`임을 본다(같으면 이 버그를 못 잡는다), `closed_at`은 `date_trunc('milliseconds', clock_timestamp())`.
- 행 → 모델 변환은 이 모듈에서만 한다. 시각은 UTC로 바꾼다(`user_repository.py`와 같은 방식).
- 부분 유니크 위반은 제약 이름(`uq_usage_segments_open`)으로 구분해 다시 조회한다. 잠금이 있어 정상 흐름에서는 나지 않는다.
- 조립 함수(`dependencies.py`)는 이 기능에서 만들지 않는다. 쓰는 곳(`component-metering`)이 생길 때 더한다.

## 변경 파일
- `src/models/`
  - `usage_segment_models.py`(새 파일): `UsageEndReason`, `UNIT_PRICES`, `UsageSegment`(frozen Pydantic, `Field(description=...)`).
  - `db_tables.py`: `usage_segments` 테이블과 제약·인덱스.
- `migrations/versions/0002_create_usage_segments.py`(새 파일): `CREATE EXTENSION IF NOT EXISTS btree_gist`, 테이블·제약·인덱스. downgrade는 테이블만 지운다. `db_tables`를 import하지 않는다.
- `src/repository/`
  - `usage_segment_repository.py`(새 파일): `UsageSegmentRepository(engine)`의 `open`·`touch`·`close`·`get_open`·`list_open`.
- `tests/`
  - `test_usage_segment_models.py`(새 파일): 모든 크기에 단가, 값 목록, 모델.
  - `integration/conftest.py`: `TRUNCATE users, usage_segments`.
  - `integration/test_usage_segment_repository.py`(새 파일): SPEC "테스트 범위"의 저장소 행. 동시 열기·닫기-열기 경합은 엔진 하나로 `asyncio.gather`(연결 풀에서 서로 다른 연결).
  - `integration/test_migrations.py`: CHECK 값 목록 = enum, 배타 제약·부분 유니크 정의 문자열 비교. 내렸다 올리기는 기존 테스트가 `0002`까지 덮는다.
- 문서
  - `backend/CLAUDE.md` 고유 모듈: `usage_segment_models.py`, `usage_segment_repository.py`, `db_tables.py`·`migrations/` 항목(Alembic 비교가 보지 못하는 것, `btree_gist`).
  - `docs/overview.md` 데이터 모델 표(제약 이름), `docs/design-notes.md`, `docs/roadmap.md`: 완료 때.

## 데이터 변경
| 항목 | 내용 |
|---|---|
| 테이블 | `usage_segments` 새로 만든다(SPEC "모델") |
| 확장 | `btree_gist`(DB에 없으면 켠다) |
| 인덱스·제약 | 부분 유니크 1, 배타 제약 1, CHECK 6, 인덱스 2 |
| 마이그레이션 | `0002`, `--rev-id 0002`. 기존 데이터 없음 |

## 외부 의존성
- 새 패키지 없음. PostgreSQL 13 이상(`btree_gist` trusted). 로컬은 17.

## 리스크 / 확인할 것
- **`ExcludeConstraint`와 Alembic 비교**: DDL 생성은 확인했다. `compare_metadata`가 이 제약을 차이로 잘못 보고하면(반영된 DB와 정의의 표현 차이), 비교에서 이 제약만 빼는 `include_object`를 테스트에 둔다. 정의 문자열 비교 테스트가 대신 지킨다.
- **동시성 테스트의 결정성**: 저장소 메서드가 트랜잭션을 스스로 열므로 순서는 테스트가 바깥에서 강제한다.
  1. 테스트용 별도 연결에서 같은 uid로 `pg_advisory_xact_lock`을 쥔다.
  2. `open`(또는 `close`와 `open`)을 task로 띄운다.
  3. `pg_locks`에서 그 잠금의 `granted = false`가 task 수만큼 될 때까지 기다린다.
  4. 테스트 연결을 커밋해 잠금을 푼다.
  - task 수는 엔진 풀 크기보다 작게 두거나 풀 크기를 명시한다(풀에서 연결을 기다리면 잠금 대기 수에 닿지 않는다).
  - 저장소의 잠금을 빼면 테스트가 실패하는지 변이로 확인한다.
- **개발 DB**: `alembic upgrade head`가 개발 DB에 `btree_gist`를 켠다. 로컬 계정은 superuser라 문제없다.
