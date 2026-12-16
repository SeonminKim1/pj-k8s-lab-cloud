"""PostgreSQL 테이블 정의(SQLAlchemy Core). 여러 도메인이 `MetaData` 하나를 함께 쓰므로 한 파일에 둔다.

- 저장소가 쿼리에 쓰고, Alembic `env.py`가 `target_metadata`(autogenerate, 스키마 비교 테스트)로 쓴다.
- 마이그레이션 파일은 이 모듈을 import하지 않는다(정의가 바뀌면 옛 마이그레이션이 새 모양을 만든다).
"""

from sqlalchemy import Column, MetaData, String, Table, Text
from sqlalchemy.dialects.postgresql import TIMESTAMP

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
