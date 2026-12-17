import pytest
from pydantic import TypeAdapter, ValidationError

from src.models.k8s_names import (
    JobName,
    UserId,
    WorkspaceName,
    is_image_ref,
    is_job_name,
    is_label_key,
    is_label_value,
    is_namespace_name,
    is_user_id,
    is_workspace_name,
    namespace_for,
    validate_image_ref,
)


# 유저 ID: 소문자·숫자·'-', 영숫자로 시작·끝, 1~58자.
@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("a", True),
        ("alice-01", True),
        ("0user", True),  # 숫자로 시작해도 된다(DNS-1123)
        ("a" * 58, True),
        ("a" * 59, False),
        ("", False),
        ("Alice", False),
        ("-alice", False),
        ("alice-", False),
        ("ali_ce", False),
    ],
)
def test_is_user_id(value: str, expected: bool) -> None:
    assert is_user_id(value) is expected


# job 이름: DNS-1035 label, 소문자로 시작, 1~30자.
@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("a", True),
        ("my-notebook-1", True),
        ("a" * 30, True),
        ("a" * 31, False),
        ("", False),
        ("1notebook", False),  # 숫자로 시작하면 DNS-1035 위반
        ("Notebook", False),
        ("notebook-", False),
        ("note.book", False),
    ],
)
def test_is_job_name(value: str, expected: bool) -> None:
    assert is_job_name(value) is expected


# 이미지 참조: 고정 태그 필수, latest 금지. 레지스트리 포트를 태그로 오인하지 않는다.
@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("quay.io/jupyter/minimal-notebook:2026-12-07", True),
        ("localhost:5000/notebook:1.0", True),
        ("quay.io/jupyter/minimal-notebook:latest", False),
        ("quay.io/jupyter/minimal-notebook", False),
        ("localhost:5000/notebook", False),
        ("notebook:", False),
        ("notebook:LATEST", False),  # 대소문자 상관없이 latest 금지
        ("notebook:1 0", False),  # 태그 문법 위반(공백)
        ("notebook:1.0\n", False),  # 끝의 개행
        ("notebook@sha256:" + "a" * 64, False),  # 다이제스트 참조는 쓰지 않음
        ("notebook:" + "a" * 129, False),  # 태그 최대 128자
    ],
)
def test_is_image_ref(value: str, expected: bool) -> None:
    assert is_image_ref(value) is expected


# validate_image_ref는 규칙 위반 시 ValueError를 던진다.
def test_validate_image_ref_raises_on_latest() -> None:
    with pytest.raises(ValueError):
        validate_image_ref("quay.io/jupyter/minimal-notebook:latest")


# 유저 전용 네임스페이스 이름은 user-{유저 ID}.
def test_namespace_for() -> None:
    assert namespace_for("alice") == "user-alice"


# Pydantic 타입은 같은 규칙으로 검증한다.
def test_pydantic_types_use_same_rules() -> None:
    assert TypeAdapter(UserId).validate_python("alice") == "alice"
    assert TypeAdapter(JobName).validate_python("my-notebook") == "my-notebook"
    with pytest.raises(ValidationError):
        TypeAdapter(UserId).validate_python("Alice")
    with pytest.raises(ValidationError):
        TypeAdapter(JobName).validate_python("a" * 31)


# workspace 이름은 job 이름과 같은 규칙이고, 타입으로도 검증된다.
@pytest.mark.parametrize(
    ("value", "expected"),
    [("my-notebook-1", True), ("a" * 30, True), ("a" * 31, False), ("1nb", False)],
)
def test_is_workspace_name(value: str, expected: bool) -> None:
    assert is_workspace_name(value) is expected
    assert is_job_name(value) is expected
    if not expected:
        with pytest.raises(ValidationError):
            TypeAdapter(WorkspaceName).validate_python(value)


# 네임스페이스 이름: DNS-1123 label, 63자 이하.
@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("kube-system", True),
        ("0ns", True),
        ("a" * 63, True),
        ("a" * 64, False),
        ("", False),
        ("Kube", False),
        ("-a", False),
        ("a.b", False),
    ],
)
def test_is_namespace_name(value: str, expected: bool) -> None:
    assert is_namespace_name(value) is expected


# 라벨 키: `[접두사/]이름`. 이름은 63자·영숫자 시작·끝, 접두사는 DNS subdomain.
@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("app", True),
        ("app.kubernetes.io/name", True),
        ("k8slab.io/tenant", True),
        ("My_Key.v1", True),
        ("a" * 63, True),
        ("a" * 64, False),
        ("", False),
        ("app/", False),
        ("/name", False),
        ("App.io/name", False),
        ("a/b/c", False),
        ("-app", False),
        ("app name", False),
    ],
)
def test_is_label_key(value: str, expected: bool) -> None:
    assert is_label_key(value) is expected


# 라벨 값: 빈 문자열도 되고, 그 밖은 라벨 이름과 같은 문법이다.
@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("traefik", True),
        ("", True),
        ("v1.2_x-y", True),
        ("a" * 64, False),
        ("-x", False),
        ("a/b", False),
        ("a b", False),
    ],
)
def test_is_label_value(value: str, expected: bool) -> None:
    assert is_label_value(value) is expected
