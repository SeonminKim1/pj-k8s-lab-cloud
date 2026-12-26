"""PostgreSQL 테이블 정의(SQLAlchemy Core). 여러 도메인이 `MetaData` 하나를 함께 쓰므로 한 파일에 둔다.

- 저장소가 쿼리에 쓰고, Alembic `env.py`가 `target_metadata`(autogenerate, 스키마 비교 테스트)로 쓴다.
- 마이그레이션 파일은 이 모듈을 import하지 않는다(정의가 바뀌면 옛 마이그레이션이 새 모양을 만든다).
"""

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    Column,
    Date,
    Identity,
    Index,
    Integer,
    MetaData,
    SmallInteger,
    String,
    Table,
    Text,
    func,
    literal_column,
)
from sqlalchemy.dialects.postgresql import TIMESTAMP, ExcludeConstraint

from src.models.usage_segment_models import UsageEndReason
from src.models.workspace_models import WorkspaceSize

# 제약·인덱스 이름 규칙(Alembic 권장 규칙 전체). 저장소가 충돌한 제약을 이름으로 구분하고,
# downgrade의 drop_constraint도 이름이 필요하므로 DB가 이름을 자동으로 붙이지 않게 모두 정한다.
# (naming_convention을 넘기면 SQLAlchemy 기본 `ix` 규칙이 사라지므로 `ix`도 함께 둔다.)
metadata = MetaData(
    naming_convention={
        "ix": "ix_%(table_name)s_%(column_0_name)s",
        "uq": "uq_%(table_name)s_%(column_0_name)s",
        "ck": "ck_%(table_name)s_%(constraint_name)s",
        "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
        "pk": "pk_%(table_name)s",
    }
)

# 유저. 이메일 대소문자 무시는 앱의 정규화(`normalize_email`)로 지킨다.
users = Table(
    "users",
    metadata,
    # 유저 ID 형식 규칙(`models/k8s_names.py`)의 최대 길이.
    Column("id", String(58), primary_key=True),
    Column("email", String(254), nullable=False, unique=True),
    Column("password_hash", Text, nullable=False),
    # 범용 DateTime에는 precision이 없어 TIMESTAMP(3)을 직접 쓴다. 값은 앱이 밀리초로 잘라 넣는다.
    Column("created_at", TIMESTAMP(timezone=True, precision=3), nullable=False),
)


def _in_values(column: str, values: list[str]) -> str:
    """CHECK 식 `column IN ('a', 'b')`. 값 목록은 enum에서 만든다(마이그레이션은 같은 값을 직접 적는다)."""
    quoted = ", ".join(f"'{value}'" for value in values)
    return f"{column} IN ({quoted})"


# 사용 구간(`docs/015-domain-usage-segment/spec.md`). 정합성은 앱이 아니라 아래 제약이 지킨다.
# CHECK·부분 인덱스의 WHERE·배타 제약의 식은 Alembic 비교가 보지 않는다. DB 정의의 기준은 마이그레이션
# `0002`·`0003`이고(`tests/integration/test_migrations.py`가 DB의 정의 문자열과 비교한다), 여기의 제약은
# 코드만 보고 스키마를 알 수 있게 남긴 문서 역할이다(`create_all`은 쓰지 않는다).
_TS = TIMESTAMP(timezone=True, precision=3)
usage_segments = Table(
    "usage_segments",
    metadata,
    Column("id", BigInteger, Identity(), primary_key=True),
    # CR uid(UUID 문자열). 외래 키는 두지 않는다(과금 기록은 유저와 따로 남는다).
    Column("workspace_uid", String(36), nullable=False),
    Column("owner_id", String(58), nullable=False),
    Column("workspace_name", String(30), nullable=False),
    Column("size", String(16), nullable=False),
    Column("unit_price", Integer, nullable=False),
    Column("started_at", _TS, nullable=False),
    Column("last_seen_at", _TS, nullable=False),
    Column("ended_at", _TS, nullable=True),
    Column("end_reason", String(16), nullable=True),
    Column("closed_at", _TS, nullable=True),
    # 집계(`daily_usage`)가 이 닫힌 구간을 반영한 DB 시각. 집계 저장소만 쓴다(`docs/017-component-billing-daily/spec.md`).
    Column("aggregated_at", _TS, nullable=True),
    # CHECK 이름은 `ck` 규칙이 `ck_usage_segments_` 접두사를 붙이므로 짧은 이름만 준다.
    CheckConstraint(
        "(ended_at IS NULL) = (end_reason IS NULL) "
        "AND (ended_at IS NULL) = (closed_at IS NULL)",
        name="closed_together",
    ),
    CheckConstraint("ended_at >= started_at", name="ended_after_start"),
    CheckConstraint("last_seen_at >= started_at", name="seen_after_start"),
    CheckConstraint(
        _in_values("end_reason", [reason.value for reason in UsageEndReason]),
        name="end_reason",
    ),
    CheckConstraint(
        _in_values("size", [size.value for size in WorkspaceSize]), name="size"
    ),
    CheckConstraint("unit_price >= 0", name="unit_price"),
    # 반영 표시는 닫힌 구간에만 둔다(열린 구간은 매 집계 다시 계산한다).
    CheckConstraint(
        "aggregated_at IS NULL OR ended_at IS NOT NULL", name="aggregated_closed"
    ),
)
# 같은 workspace의 구간끼리 시간이 겹치지 않는다. 열린 구간은 끝이 무한대다. `btree_gist` 확장이 필요하다.
usage_segments.append_constraint(
    ExcludeConstraint(
        (usage_segments.c.workspace_uid, "="),
        (
            func.tstzrange(
                usage_segments.c.started_at,
                usage_segments.c.ended_at,
                literal_column("'[)'"),
            ),
            "&&",
        ),
        name="ex_usage_segments_no_overlap",
        using="gist",
    )
)
# 열린 구간은 workspace당 하나. `ix` 규칙을 타지 않게 이름을 직접 준다.
Index(
    "uq_usage_segments_open",
    usage_segments.c.workspace_uid,
    unique=True,
    postgresql_where=usage_segments.c.ended_at.is_(None),
)
# 마지막 끝 시각 조회(겹침 방지)와 집계의 workspace별 구간 조회.
Index(
    "ix_usage_segments_workspace_uid",
    usage_segments.c.workspace_uid,
    usage_segments.c.ended_at,
)
# 아직 집계에 반영되지 않은 닫힌 구간. 집계가 `id` 순서로 배치를 읽는다.
Index(
    "ix_usage_segments_unaggregated",
    usage_segments.c.id,
    postgresql_where=usage_segments.c.ended_at.is_not(None)
    & usage_segments.c.aggregated_at.is_(None),
)

# 날짜별 사용량(`docs/017-component-billing-daily/spec.md`). 사용 구간에서 언제든 다시 만들 수 있는 파생 데이터다.
# CHECK는 `usage_segments`와 같이 Alembic 비교가 보지 않는다. 기준은 마이그레이션 `0003`이다(`test_migrations.py`가 비교).
# 금액은 정수 원본 `price_ms`(단가(원/시간) × 밀리초의 합)이고, 원 단위는 표시할 때 3,600,000으로 나눈다.
daily_usage = Table(
    "daily_usage",
    metadata,
    Column("workspace_uid", String(36), primary_key=True),
    Column("usage_date", Date, primary_key=True),  # 한국 날짜(Asia/Seoul)
    Column("owner_id", String(58), nullable=False),
    Column("workspace_name", String(30), nullable=False),
    Column("usage_ms", BigInteger, nullable=False),
    Column("price_ms", BigInteger, nullable=False),
    CheckConstraint("usage_ms > 0", name="usage_ms"),
    CheckConstraint("price_ms >= 0", name="price_ms"),
)
# `api-usage`의 유저·기간 조회.
Index(
    "ix_daily_usage_owner_id_usage_date",
    daily_usage.c.owner_id,
    daily_usage.c.usage_date,
)

# `daily_usage`를 만든 시간대(행 하나, `docs/047-domain-usage-kst-day/spec.md`). 코드의 시간대와 다르거나 행이 없으면
# 일 집계가 `daily_usage`를 지우고 다시 만든다. CHECK의 기준은 마이그레이션 `0004`다.
daily_usage_basis = Table(
    "daily_usage_basis",
    metadata,
    Column("id", SmallInteger, primary_key=True),
    Column("time_zone", String(64), nullable=False),
    Column("updated_at", TIMESTAMP(timezone=True, precision=3), nullable=False),
    CheckConstraint("id = 1", name="single_row"),
)
