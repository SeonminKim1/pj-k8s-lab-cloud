"""daily_usage 테이블, usage_segments 집계 반영 표시

Revision ID: 0003
Revises: 0002
Create Date: 2026-12-20

이 파일은 `src.models.db_tables`를 import하지 않는다(`0002`와 같은 이유).
- `daily_usage`: (workspace, UTC 날짜)마다 사용 시간(ms)과 금액 원본(단가 × ms의 합).
- `usage_segments.aggregated_at`: 집계가 닫힌 구간을 반영한 시각. 아직 반영되지 않은 닫힌 구간은 부분 인덱스로 찾는다.
  그래서 `closed_at`으로 찾던 인덱스는 지운다(`docs/017-component-billing-daily/spec.md`).
null 컬럼 추가는 테이블을 다시 쓰지 않는다. 기존 행은 null이라 첫 집계가 모두 반영한다.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0003"
down_revision: str | Sequence[str] | None = "0002"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """`daily_usage`를 만들고 `usage_segments`에 반영 표시를 더한다."""
    op.create_table(
        "daily_usage",
        sa.Column("workspace_uid", sa.String(36), nullable=False),
        sa.Column("usage_date", sa.Date(), nullable=False),
        sa.Column("owner_id", sa.String(58), nullable=False),
        sa.Column("workspace_name", sa.String(30), nullable=False),
        sa.Column("usage_ms", sa.BigInteger(), nullable=False),
        sa.Column("price_ms", sa.BigInteger(), nullable=False),
        sa.PrimaryKeyConstraint("workspace_uid", "usage_date", name="pk_daily_usage"),
        sa.CheckConstraint("usage_ms > 0", name=op.f("ck_daily_usage_usage_ms")),
        sa.CheckConstraint("price_ms >= 0", name=op.f("ck_daily_usage_price_ms")),
    )
    op.create_index(
        "ix_daily_usage_owner_id_usage_date",
        "daily_usage",
        ["owner_id", "usage_date"],
    )

    op.add_column(
        "usage_segments",
        sa.Column(
            "aggregated_at",
            postgresql.TIMESTAMP(timezone=True, precision=3),
            nullable=True,
        ),
    )
    op.create_check_constraint(
        op.f("ck_usage_segments_aggregated_closed"),
        "usage_segments",
        "aggregated_at IS NULL OR ended_at IS NOT NULL",
    )
    op.create_index(
        "ix_usage_segments_unaggregated",
        "usage_segments",
        ["id"],
        postgresql_where=sa.text("ended_at IS NOT NULL AND aggregated_at IS NULL"),
    )
    op.drop_index("ix_usage_segments_closed_at", table_name="usage_segments")


def downgrade() -> None:
    """반대 순서로 되돌린다. `ix_usage_segments_closed_at`은 `0002`와 같은 정의로 다시 만든다."""
    op.create_index("ix_usage_segments_closed_at", "usage_segments", ["closed_at"])
    op.drop_index("ix_usage_segments_unaggregated", table_name="usage_segments")
    op.drop_constraint(
        op.f("ck_usage_segments_aggregated_closed"), "usage_segments", type_="check"
    )
    op.drop_column("usage_segments", "aggregated_at")
    op.drop_index("ix_daily_usage_owner_id_usage_date", table_name="daily_usage")
    op.drop_table("daily_usage")
