"""PostgreSQL 엔진. 앱(async)과 Alembic(sync)이 같은 접속 정보를 쓴다."""

import os
from typing import Any

from sqlalchemy import text
from sqlalchemy.exc import InterfaceError, OperationalError
from sqlalchemy.exc import TimeoutError as PoolTimeoutError
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine

# 접속 URL(SQLAlchemy 형식). 기본값은 로컬 개발용 컨테이너(`docs/getting-started.md`).
DATABASE_URL = os.getenv(
    "DATABASE_URL", "postgresql+psycopg://k8s_lab:k8s_lab@localhost:5432/k8s_lab"
)
# 연결을 맺을 때 기다리는 최대 시간(초). libpq는 정수 초만 받고 2 미만은 2로 본다.
DATABASE_CONNECT_TIMEOUT_S = int(os.getenv("DATABASE_CONNECT_TIMEOUT_S", "5"))
# 쿼리 하나가 실행되는 최대 시간(ms). 넘으면 DB가 쿼리를 취소하고 예외가 올라와 500이 된다.
DATABASE_STATEMENT_TIMEOUT_MS = int(os.getenv("DATABASE_STATEMENT_TIMEOUT_MS", "5000"))


def connect_args(*, statement_timeout: bool) -> dict[str, Any]:
    """psycopg 연결 인자. 마이그레이션은 큰 DDL이 있을 수 있어 쿼리 시간 제한을 걸지 않는다."""
    args: dict[str, Any] = {"connect_timeout": DATABASE_CONNECT_TIMEOUT_S}
    if statement_timeout:
        # `options`는 libpq conninfo로 그대로 넘어가 연결마다 서버 설정을 바꾼다.
        args["options"] = f"-c statement_timeout={DATABASE_STATEMENT_TIMEOUT_MS}"
    return args


def create_db_engine(url: str = DATABASE_URL) -> AsyncEngine:
    """앱의 async 엔진. 연결은 첫 사용 때 맺는다.

    `pool_pre_ping`: DB가 재시작된 뒤 풀에 남은 끊긴 연결로 요청이 실패하지 않게 꺼낼 때 확인한다.
    `hide_parameters`: DB 에러 문자열에 쿼리 값(`[parameters: ...]`)을 싣지 않는다. 에러는 로그(operator 경고의 `%s`,
    500 traceback)로 나가므로, 실으면 이메일·비밀번호 해시·유저 ID가 남는다. PostgreSQL 메시지 자체에 든 값(형 변환 실패 등)은 숨기지 못한다.
    테스트는 같은 설정으로 URL만 바꿔 만든다(기본 인자는 정의 시점에 정해지므로 `DATABASE_URL`을 바꿔도 소용없다).
    """
    return create_async_engine(
        url,
        pool_pre_ping=True,
        hide_parameters=True,
        connect_args=connect_args(statement_timeout=True),
    )


async def check_connection(engine: AsyncEngine) -> None:
    """`SELECT 1`로 DB에 닿는지 확인한다. 실패하면 예외가 올라가 기동이 실패한다."""
    async with engine.connect() as connection:
        await connection.execute(text("SELECT 1"))


def is_transient_db_error(error: BaseException) -> bool:
    """다시 하면 될 수 있는 DB 오류인지(연결 실패·끊김, 타임아웃). DB 예외의 분류 기준은 여기 하나다.

    psycopg의 연결 실패·쿼리 취소(statement_timeout)는 SQLAlchemy가 `OperationalError`로 감싼다.
    풀에서 연결을 기다리다 넘긴 시간(`sqlalchemy.exc.TimeoutError`)은 어느 쪽의 하위 클래스도 아니라 따로 본다.
    제약 위반(`IntegrityError`) 같은 것은 다시 해도 같으므로 False다.
    """
    return isinstance(error, OperationalError | InterfaceError | PoolTimeoutError)
