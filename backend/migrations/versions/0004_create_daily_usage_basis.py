"""daily_usage_basis 테이블

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-26

이 파일은 `src.models.db_tables`를 import하지 않는다(`0002`와 같은 이유).
- `daily_usage_basis`: 지금 `daily_usage`를 만든 시간대(행 하나). 빈 채로 만든다. 행이 없으면 UTC로 만든 집계로 보고,
  operator의 일 집계가 행을 지우고 한국 날짜로 다시 만든다(`docs/047-domain-usage-kst-day/spec.md` "다시 집계").
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0004"
down_revision: str | Sequence[str] | None = "0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """빈 `daily_usage_basis`를 만든다."""
    op.create_table(
        "daily_usage_basis",
        sa.Column("id", sa.SmallInteger(), nullable=False),
        sa.Column("time_zone", sa.String(64), nullable=False),
        sa.Column(
            "updated_at",
            postgresql.TIMESTAMP(timezone=True, precision=3),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id", name="pk_daily_usage_basis"),
        sa.CheckConstraint("id = 1", name=op.f("ck_daily_usage_basis_single_row")),
    )


def downgrade() -> None:
    """테이블을 지운다. 옛 코드로 되돌리는 순서는 `docs/deploy.md`에 있다(일 집계를 비워야 한다)."""
    op.drop_table("daily_usage_basis")
