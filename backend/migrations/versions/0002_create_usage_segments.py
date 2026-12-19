"""usage_segments 테이블

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-19

이 파일은 `src.models.db_tables`를 import하지 않는다. 컬럼·제약 이름·CHECK 값 목록을 직접 적어
테이블 정의가 나중에 바뀌어도 이 마이그레이션이 만드는 모양은 그대로다.
배타 제약에 `btree_gist`가 필요하다(PostgreSQL 13부터 trusted: DB 소유자면 켤 수 있다).
CHECK 이름은 `op.f()`로 감싼다. 감싸지 않으면 env의 이름 규칙(`ck_%(table_name)s_...`)이 접두사를 한 번 더 붙인다.
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0002"
down_revision: str | Sequence[str] | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    """확장 `btree_gist`, 사용 구간 테이블과 제약·인덱스를 만든다."""
    op.execute("CREATE EXTENSION IF NOT EXISTS btree_gist")
    ts = postgresql.TIMESTAMP(timezone=True, precision=3)
    op.create_table(
        "usage_segments",
        sa.Column("id", sa.BigInteger(), sa.Identity(), nullable=False),
        sa.Column("workspace_uid", sa.String(36), nullable=False),
        sa.Column("owner_id", sa.String(58), nullable=False),
        sa.Column("workspace_name", sa.String(30), nullable=False),
        sa.Column("size", sa.String(16), nullable=False),
        sa.Column("unit_price", sa.Integer(), nullable=False),
        sa.Column("started_at", ts, nullable=False),
        sa.Column("last_seen_at", ts, nullable=False),
        sa.Column("ended_at", ts, nullable=True),
        sa.Column("end_reason", sa.String(16), nullable=True),
        sa.Column("closed_at", ts, nullable=True),
        sa.PrimaryKeyConstraint("id", name="pk_usage_segments"),
        sa.CheckConstraint(
            "(ended_at IS NULL) = (end_reason IS NULL) "
            "AND (ended_at IS NULL) = (closed_at IS NULL)",
            name=op.f("ck_usage_segments_closed_together"),
        ),
        sa.CheckConstraint(
            "ended_at >= started_at", name=op.f("ck_usage_segments_ended_after_start")
        ),
        sa.CheckConstraint(
            "last_seen_at >= started_at",
            name=op.f("ck_usage_segments_seen_after_start"),
        ),
        sa.CheckConstraint(
            "end_reason IN ('stopped', 'idle', 'deleted', 'failed', 'interrupted')",
            name=op.f("ck_usage_segments_end_reason"),
        ),
        sa.CheckConstraint(
            "size IN ('small', 'medium', 'large')", name=op.f("ck_usage_segments_size")
        ),
        sa.CheckConstraint(
            "unit_price >= 0", name=op.f("ck_usage_segments_unit_price")
        ),
    )
    op.create_index(
        "uq_usage_segments_open",
        "usage_segments",
        ["workspace_uid"],
        unique=True,
        postgresql_where=sa.text("ended_at IS NULL"),
    )
    # 배타 제약은 부분 유니크 인덱스 뒤에 만든다. PostgreSQL은 인덱스를 만든 순서대로 검사하므로,
    # 열린 구간 둘은 배타 제약보다 먼저 `uq_usage_segments_open`에 걸려 "이미 열림"으로 구분된다.
    # 나중 마이그레이션이 `uq_usage_segments_open`을 다시 만들면 배타 제약도 그 뒤에 다시 만든다(순서가 뒤집힌다).
    # `op.create_exclude_constraint`는 식 요소(tstzrange)를 받지 못해 SQL로 직접 쓴다.
    op.execute(
        "ALTER TABLE usage_segments ADD CONSTRAINT ex_usage_segments_no_overlap "
        "EXCLUDE USING gist "
        "(workspace_uid WITH =, tstzrange(started_at, ended_at, '[)') WITH &&)"
    )
    op.create_index(
        "ix_usage_segments_workspace_uid",
        "usage_segments",
        ["workspace_uid", "ended_at"],
    )
    op.create_index("ix_usage_segments_closed_at", "usage_segments", ["closed_at"])


def downgrade() -> None:
    """테이블만 지운다. `btree_gist`는 다른 객체가 쓸 수 있어 남긴다."""
    op.drop_table("usage_segments")
