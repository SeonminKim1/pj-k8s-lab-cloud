"""users 테이블

Revision ID: 0001
Revises:
Create Date: 2026-12-16

이 파일은 `src.models.db_tables`를 import하지 않는다. 컬럼과 제약 이름을 직접 적어
테이블 정의가 나중에 바뀌어도 이 마이그레이션이 만드는 모양은 그대로다.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0001"
down_revision: str | Sequence[str] | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """유저 테이블과 두 제약(`pk_users`, `uq_users_email`)을 만든다."""
    op.create_table(
        "users",
        sa.Column("id", sa.String(58), nullable=False),
        sa.Column("email", sa.String(254), nullable=False),
        sa.Column("password_hash", sa.Text(), nullable=False),
        sa.Column(
            "created_at",
            postgresql.TIMESTAMP(timezone=True, precision=3),
            nullable=False,
        ),
        sa.PrimaryKeyConstraint("id", name="pk_users"),
        sa.UniqueConstraint("email", name="uq_users_email"),
    )


def downgrade() -> None:
    """유저 테이블을 지운다."""
    op.drop_table("users")
