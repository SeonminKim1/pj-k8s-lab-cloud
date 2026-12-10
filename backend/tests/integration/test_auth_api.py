from collections.abc import Iterator

import pytest
from fastapi.testclient import TestClient
from pymongo import AsyncMongoClient
from pymongo.asynchronous.database import AsyncDatabase

from src import main

from .conftest import MONGODB_TEST_URL, TEST_DB_NAME

pytestmark = pytest.mark.integration

_EMAIL = "alice@example.com"
_PASSWORD = "correct-horse-battery"


@pytest.fixture
def client(db: AsyncDatabase, monkeypatch: pytest.MonkeyPatch) -> Iterator[TestClient]:
    """실제 lifespan(JWT 설정·해시 풀·테스트 DB 인덱스)으로 띄운 앱. db fixture가 users를 비운다."""
    monkeypatch.setattr(
        main,
        "create_mongo_client",
        lambda: AsyncMongoClient(
            MONGODB_TEST_URL, tz_aware=True, serverSelectionTimeoutMS=2000
        ),
    )
    monkeypatch.setattr(main, "get_database", lambda client: client[TEST_DB_NAME])
    with TestClient(main.app) as test_client:
        yield test_client


# 실제 MongoDB·argon2·JWT로 가입 → 로그인 → 내 정보가 이어진다.
def test_signup_login_me(client: TestClient) -> None:
    signup = client.post(
        "/api/v1/auth/signup", json={"email": _EMAIL, "password": _PASSWORD}
    )
    assert signup.status_code == 201
    login = client.post(
        "/api/v1/auth/login", json={"email": "ALICE@example.com", "password": _PASSWORD}
    )
    assert login.status_code == 200
    token = login.json()["access_token"]
    me = client.get("/api/v1/users/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json() == signup.json()


# 대소문자만 다른 이메일로 다시 가입하면 유니크 인덱스가 막아 400이다.
def test_signup_duplicated(client: TestClient) -> None:
    body = {"email": _EMAIL, "password": _PASSWORD}
    assert client.post("/api/v1/auth/signup", json=body).status_code == 201
    duplicated = client.post(
        "/api/v1/auth/signup", json={**body, "email": "Alice@Example.com"}
    )
    assert duplicated.status_code == 400
    assert duplicated.json()["code"] == "user_email_duplicated"
