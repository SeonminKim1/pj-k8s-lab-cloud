import pytest
from alembic import command
from alembic.autogenerate import compare_metadata
from alembic.runtime.migration import MigrationContext
from sqlalchemy import create_engine, text

from src.models.db_tables import metadata
from src.models.usage_segment_models import UsageEndReason
from src.models.workspace_models import WorkspaceSize

from .conftest import DATABASE_TEST_URL, alembic_config

pytestmark = pytest.mark.integration


# 마이그레이션을 적용한 스키마가 코드의 테이블 정의(`db_tables`)와 같다.
# 기본 키 이름의 차이는 잡지 못하므로 제약 이름은 저장소 테스트의 실제 충돌로 확인한다.
def test_schema_matches_metadata(pg_schema: None) -> None:
    engine = create_engine(DATABASE_TEST_URL)
    try:
        with engine.connect() as connection:
            context = MigrationContext.configure(
                connection, opts={"compare_type": True}
            )
            assert compare_metadata(context, metadata) == []
    finally:
        engine.dispose()


# 끝까지 내렸다가 다시 올릴 수 있다. 실패해도 다른 테스트가 공유 스키마를 쓰도록 head로 되돌린다.
def test_downgrade_and_upgrade(pg_schema: None) -> None:
    config = alembic_config()
    try:
        command.downgrade(config, "base")
    finally:
        command.upgrade(config, "head")


# --- Alembic 비교가 보지 못하는 정의(usage_segments) ---
# CHECK, 부분 인덱스의 WHERE, 배타 제약의 식, 제약 이름은 `compare_metadata`가 비교하지 않는다
# (Alembic 1.20 실험: 바꿔도 차이 없음). 마이그레이션을 적용한 DB의 정의 문자열과 직접 비교한다.


def _definitions(query: str) -> dict[str, str]:
    engine = create_engine(DATABASE_TEST_URL)
    try:
        with engine.connect() as connection:
            return {
                name: definition for name, definition in connection.execute(text(query))
            }
    finally:
        engine.dispose()


def _any_of(column: str, values: list[str]) -> str:
    """PostgreSQL이 `column IN (...)` CHECK를 다시 쓴 모양."""
    items = ", ".join(f"'{value}'::character varying" for value in values)
    return f"CHECK ((({column})::text = ANY ((ARRAY[{items}])::text[])))"


# 제약 이름과 식이 SPEC과 같다. 끝 사유·크기 값 목록은 코드의 enum과 같다(어긋나면 여기서 걸린다).
def test_usage_segment_constraints(pg_schema: None) -> None:
    constraints = _definitions(
        "SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint "
        "WHERE conrelid = 'usage_segments'::regclass"
    )
    assert constraints == {
        "pk_usage_segments": "PRIMARY KEY (id)",
        "ck_usage_segments_closed_together": (
            "CHECK ((((ended_at IS NULL) = (end_reason IS NULL)) "
            "AND ((ended_at IS NULL) = (closed_at IS NULL))))"
        ),
        "ck_usage_segments_ended_after_start": "CHECK ((ended_at >= started_at))",
        "ck_usage_segments_seen_after_start": "CHECK ((last_seen_at >= started_at))",
        "ck_usage_segments_end_reason": _any_of(
            "end_reason", [reason.value for reason in UsageEndReason]
        ),
        "ck_usage_segments_size": _any_of(
            "size", [size.value for size in WorkspaceSize]
        ),
        "ck_usage_segments_unit_price": "CHECK ((unit_price >= 0))",
        "ck_usage_segments_aggregated_closed": (
            "CHECK (((aggregated_at IS NULL) OR (ended_at IS NOT NULL)))"
        ),
        "ex_usage_segments_no_overlap": (
            "EXCLUDE USING gist (workspace_uid WITH =, "
            "tstzrange(started_at, ended_at, '[)'::text) WITH &&)"
        ),
    }


# 부분 유니크 인덱스의 WHERE와 조회용 인덱스의 열이 SPEC과 같다.
def test_usage_segment_indexes(pg_schema: None) -> None:
    indexes = _definitions(
        "SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'usage_segments'"
    )
    prefix = "CREATE {unique}INDEX {name} ON public.usage_segments USING "
    assert indexes == {
        "pk_usage_segments": prefix.format(unique="UNIQUE ", name="pk_usage_segments")
        + "btree (id)",
        "uq_usage_segments_open": prefix.format(
            unique="UNIQUE ", name="uq_usage_segments_open"
        )
        + "btree (workspace_uid) WHERE (ended_at IS NULL)",
        "ix_usage_segments_workspace_uid": prefix.format(
            unique="", name="ix_usage_segments_workspace_uid"
        )
        + "btree (workspace_uid, ended_at)",
        "ix_usage_segments_unaggregated": prefix.format(
            unique="", name="ix_usage_segments_unaggregated"
        )
        + "btree (id) WHERE ((ended_at IS NOT NULL) AND (aggregated_at IS NULL))",
        # 배타 제약이 만드는 gist 인덱스.
        "ex_usage_segments_no_overlap": prefix.format(
            unique="", name="ex_usage_segments_no_overlap"
        )
        + "gist (workspace_uid, tstzrange(started_at, ended_at, '[)'::text))",
    }


# --- Alembic 비교가 보지 못하는 정의(daily_usage) ---


# 기본 키와 CHECK 둘이 SPEC과 같다.
def test_daily_usage_constraints(pg_schema: None) -> None:
    constraints = _definitions(
        "SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint "
        "WHERE conrelid = 'daily_usage'::regclass"
    )
    assert constraints == {
        "pk_daily_usage": "PRIMARY KEY (workspace_uid, usage_date)",
        "ck_daily_usage_usage_ms": "CHECK ((usage_ms > 0))",
        "ck_daily_usage_price_ms": "CHECK ((price_ms >= 0))",
    }


# 유저·기간 조회 인덱스가 SPEC과 같다.
def test_daily_usage_indexes(pg_schema: None) -> None:
    indexes = _definitions(
        "SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'daily_usage'"
    )
    prefix = "CREATE {unique}INDEX {name} ON public.daily_usage USING "
    assert indexes == {
        "pk_daily_usage": prefix.format(unique="UNIQUE ", name="pk_daily_usage")
        + "btree (workspace_uid, usage_date)",
        "ix_daily_usage_owner_id_usage_date": prefix.format(
            unique="", name="ix_daily_usage_owner_id_usage_date"
        )
        + "btree (owner_id, usage_date)",
    }


# 기준 테이블은 행 하나만 둔다(PK와 CHECK).
def test_daily_usage_basis_constraints(pg_schema: None) -> None:
    constraints = _definitions(
        "SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint "
        "WHERE conrelid = 'daily_usage_basis'::regclass"
    )
    assert constraints == {
        "pk_daily_usage_basis": "PRIMARY KEY (id)",
        "ck_daily_usage_basis_single_row": "CHECK ((id = 1))",
    }
