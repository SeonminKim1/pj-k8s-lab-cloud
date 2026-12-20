from typing import Any

import pytest
from sqlalchemy.exc import IntegrityError, InterfaceError, OperationalError
from sqlalchemy.exc import TimeoutError as PoolTimeoutError

from src.core.db import postgres


# 앱 엔진은 끊긴 연결 확인, 쿼리 값 숨김, 두 타임아웃(연결·쿼리)을 켠다. 연결은 만들지 않는다.
# connect_args는 엔진의 공개 속성으로 남지 않아 create_async_engine에 넘어간 인자를 본다.
def test_create_db_engine_settings(monkeypatch: pytest.MonkeyPatch) -> None:
    calls: list[tuple[str, dict[str, Any]]] = []

    def fake_create_async_engine(url: str, **kwargs: Any) -> object:
        calls.append((url, kwargs))
        return object()

    monkeypatch.setattr(postgres, "create_async_engine", fake_create_async_engine)
    monkeypatch.setattr(postgres, "DATABASE_CONNECT_TIMEOUT_S", 7)
    monkeypatch.setattr(postgres, "DATABASE_STATEMENT_TIMEOUT_MS", 1234)

    postgres.create_db_engine("postgresql+psycopg://u:p@db:5432/x")

    assert calls == [
        (
            "postgresql+psycopg://u:p@db:5432/x",
            {
                "pool_pre_ping": True,
                "hide_parameters": True,
                "connect_args": {
                    "connect_timeout": 7,
                    "options": "-c statement_timeout=1234",
                },
            },
        )
    ]


# 마이그레이션용 연결 인자에는 쿼리 시간 제한이 없다(큰 DDL이 끊기지 않게).
def test_connect_args_without_statement_timeout() -> None:
    assert postgres.connect_args(statement_timeout=False) == {
        "connect_timeout": postgres.DATABASE_CONNECT_TIMEOUT_S
    }


# 연결 실패·끊김·타임아웃(SQLAlchemy가 감싼 OperationalError·InterfaceError)만 일시적 오류다.
# 제약 위반이나 그 밖의 예외는 다시 해도 같으므로 아니다.
@pytest.mark.parametrize(
    ("error", "expected"),
    [
        (OperationalError("SELECT 1", {}, Exception("connection refused")), True),
        (InterfaceError("SELECT 1", {}, Exception("connection closed")), True),
        (PoolTimeoutError("QueuePool limit reached"), True),
        (IntegrityError("INSERT", {}, Exception("duplicate key")), False),
        (ValueError("bug"), False),
    ],
)
def test_is_transient_db_error(error: BaseException, expected: bool) -> None:
    assert postgres.is_transient_db_error(error) is expected
