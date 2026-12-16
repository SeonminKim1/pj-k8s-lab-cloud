from typing import Any

import pytest

from src.core.db import postgres


# 앱 엔진은 끊긴 연결 확인과 두 타임아웃(연결·쿼리)을 켠다. 연결은 만들지 않는다.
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
