import hashlib

import pytest

from src.core.operator_settings import WORKSPACE_HOST_DOMAIN_MAX_LENGTH
from src.models.workspace_models import WORKSPACE_URL_MAX_LENGTH
from src.services.workspace_access import (
    WorkspaceAccess,
    is_token,
    new_token,
    token_hash,
    workspace_host,
    workspace_url,
)

UID = "6f1c2a9e-4b7d-4e2a-9c1f-0d8e7a6b5c4d"


# 호스트는 `w` + uid SHA-256 앞 16자 + 도메인이다. 이름·유저 ID가 들어가지 않는다.
def test_host_format() -> None:
    host = workspace_host(uid=UID, domain="127.0.0.1.sslip.io")
    expected = "w" + hashlib.sha256(UID.encode()).hexdigest()[:16]
    assert host == f"{expected}.127.0.0.1.sslip.io"
    assert len(host.split(".")[0]) == 17


# 같은 uid면 같고, 다른 uid(지우고 다시 만든 CR)면 다르다.
def test_host_depends_only_on_uid() -> None:
    assert workspace_host(uid=UID, domain="d.io") == workspace_host(
        uid=UID, domain="d.io"
    )
    assert workspace_host(uid=UID, domain="d.io") != workspace_host(
        uid=UID.replace("6", "7"), domain="d.io"
    )


@pytest.mark.parametrize(
    ("scheme", "port", "expected"),
    [
        ("http", 8080, "http://h.d.io:8080/"),
        ("https", None, "https://h.d.io/"),
        ("http", None, "http://h.d.io/"),
    ],
)
def test_url(scheme: str, port: int | None, expected: str) -> None:
    assert workspace_url(host="h.d.io", scheme=scheme, port=port) == expected


# 가장 긴 설정(https, 200자 도메인, 5자리 포트)의 URL도 CRD 한도 안이다.
def test_longest_url_fits_status() -> None:
    domain = "a" * WORKSPACE_HOST_DOMAIN_MAX_LENGTH
    url = workspace_url(
        host=workspace_host(uid=UID, domain=domain), scheme="https", port=65535
    )
    assert len(url) <= WORKSPACE_URL_MAX_LENGTH


# 새 토큰은 형식에 맞고 매번 다르다.
def test_new_token() -> None:
    tokens = {new_token() for _ in range(100)}
    assert len(tokens) == 100
    assert all(is_token(t) for t in tokens)


@pytest.mark.parametrize(
    "value",
    [
        "",
        "a" * 42,
        "a" * 44,
        "a" * 42 + "=",
        "a" * 42 + "+",
        "a" * 42 + "\n",
        "가" * 43,
    ],
)
def test_is_token_rejects(value: str) -> None:
    assert not is_token(value)


# 해시는 SHA-256 앞 16자이고, 빈 토큰(삭제 흐름)이면 빈 값이다.
def test_token_hash() -> None:
    token = new_token()
    assert token_hash(token) == hashlib.sha256(token.encode()).hexdigest()[:16]
    assert token_hash("") == ""


# repr·str에 토큰 원문이 찍히지 않는다(예외·로그에 섞이지 않게).
def test_access_repr_hides_token() -> None:
    token = new_token()
    access = WorkspaceAccess(host="h.d.io", token=token)
    assert token not in repr(access)
    assert token not in str(access)
