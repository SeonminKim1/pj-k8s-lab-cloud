from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from src import main
from src.main import app

client = TestClient(app)


# 앱이 import·기동되고 OpenAPI 문서가 열리는지 확인한다.
def test_openapi_docs() -> None:
    response = client.get("/docs")
    assert response.status_code == 200


# Mongo 클라이언트 생성이 실패해도 먼저 만든 해시 풀은 닫힌다(DB에는 붙지 않는다).
async def test_lifespan_closes_pool_when_client_fails(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    created: list[ThreadPoolExecutor] = []

    def build_pool() -> ThreadPoolExecutor:
        pool = ThreadPoolExecutor(max_workers=1)
        created.append(pool)
        return pool

    def fail() -> None:
        raise RuntimeError("bad url")

    monkeypatch.setattr(main, "build_hash_executor", build_pool)
    monkeypatch.setattr(main, "create_mongo_client", fail)
    with pytest.raises(RuntimeError, match="bad url"):
        async with main.lifespan(FastAPI()):
            pass
    with pytest.raises(RuntimeError):
        created[0].submit(lambda: 1)
