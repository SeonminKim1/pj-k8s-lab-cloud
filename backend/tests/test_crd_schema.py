"""CRD YAML(`deploy/crds/`)과 코드의 값 목록·이름 규칙이 같은지 확인한다.

CRD는 손으로 쓰므로, 코드의 enum이나 이름 규칙을 바꾸고 CRD를 빠뜨리면 여기서 잡힌다.
"""

from enum import StrEnum
from pathlib import Path
from typing import Any

import pytest
import yaml

from src.models.k8s_names import (
    USER_ID_MAX_LENGTH,
    USER_ID_PATTERN,
    WORKSPACE_NAME_MAX_LENGTH,
    WORKSPACE_NAME_PATTERN,
)
from src.models.tenant_models import (
    TENANT_KIND,
    TENANT_PLURAL,
    TenantPhase,
    TenantReason,
)
from src.models.workspace_models import (
    CRD_GROUP,
    CRD_VERSION,
    WORKSPACE_KIND,
    WORKSPACE_PLURAL,
    WORKSPACE_URL_MAX_LENGTH,
    WorkspaceDesiredState,
    WorkspacePhase,
    WorkspaceReason,
    WorkspaceSize,
    WorkspaceType,
)

CRD_DIR = Path(__file__).resolve().parents[2] / "deploy" / "crds"


def _load(file_name: str) -> dict[str, Any]:
    """CRD 파일 하나를 읽는다."""
    return yaml.safe_load((CRD_DIR / file_name).read_text(encoding="utf-8"))


def _schema(crd: dict[str, Any]) -> dict[str, Any]:
    """유일한 버전의 openAPIV3Schema."""
    (version,) = crd["spec"]["versions"]
    return version["schema"]["openAPIV3Schema"]


def _name_rules(pattern: str, max_length: int) -> list[str]:
    """이름 규칙(패턴, 길이)으로 만든 CEL 규칙 기대값. CEL `matches`는 부분 일치라 앵커를 붙인다."""
    return [
        f"self.metadata.name.matches('^{pattern}$')",
        f"self.metadata.name.size() <= {max_length}",
    ]


@pytest.fixture(scope="module")
def workspace_crd() -> dict[str, Any]:
    return _load("workspaces.yaml")


@pytest.fixture(scope="module")
def tenant_crd() -> dict[str, Any]:
    return _load("tenants.yaml")


# 그룹·버전·kind·복수형이 코드 상수와 같다.
def test_names_match_constants(
    workspace_crd: dict[str, Any], tenant_crd: dict[str, Any]
) -> None:
    for crd, kind, plural in [
        (workspace_crd, WORKSPACE_KIND, WORKSPACE_PLURAL),
        (tenant_crd, TENANT_KIND, TENANT_PLURAL),
    ]:
        assert crd["metadata"]["name"] == f"{plural}.{CRD_GROUP}"
        assert crd["spec"]["group"] == CRD_GROUP
        assert crd["spec"]["names"]["kind"] == kind
        assert crd["spec"]["names"]["plural"] == plural
        assert [v["name"] for v in crd["spec"]["versions"]] == [CRD_VERSION]


# Workspace spec·status의 enum과 기본값이 코드의 값 목록과 같다.
def test_workspace_enums_match_code(workspace_crd: dict[str, Any]) -> None:
    properties = _schema(workspace_crd)["properties"]
    spec = properties["spec"]["properties"]
    status = properties["status"]["properties"]

    assert spec["type"]["enum"] == [v.value for v in WorkspaceType]
    assert spec["size"]["enum"] == [v.value for v in WorkspaceSize]
    assert spec["desiredState"]["enum"] == [v.value for v in WorkspaceDesiredState]
    assert spec["desiredState"]["default"] == WorkspaceDesiredState.RUNNING.value
    assert status["phase"]["enum"] == [v.value for v in WorkspacePhase]


# Tenant status의 enum이 코드와 같다.
def test_tenant_enums_match_code(tenant_crd: dict[str, Any]) -> None:
    status = _schema(tenant_crd)["properties"]["status"]["properties"]
    assert status["phase"]["enum"] == [v.value for v in TenantPhase]


# 이름 CEL 규칙이 k8s_names.py의 패턴·길이로 만든 규칙과 정확히 같다.
def test_name_rules_match_k8s_names(
    workspace_crd: dict[str, Any], tenant_crd: dict[str, Any]
) -> None:
    workspace_rules = [
        r["rule"] for r in _schema(workspace_crd)["x-kubernetes-validations"]
    ]
    tenant_rules = [r["rule"] for r in _schema(tenant_crd)["x-kubernetes-validations"]]

    assert workspace_rules == _name_rules(
        WORKSPACE_NAME_PATTERN, WORKSPACE_NAME_MAX_LENGTH
    )
    assert tenant_rules == _name_rules(USER_ID_PATTERN, USER_ID_MAX_LENGTH)


# spec은 필수이고, type·size는 만든 뒤 바꿀 수 없다.
def test_workspace_spec_required_and_immutable(workspace_crd: dict[str, Any]) -> None:
    schema = _schema(workspace_crd)
    spec = schema["properties"]["spec"]

    assert schema["required"] == ["spec"]
    assert spec["required"] == ["type", "size"]
    for field in ("type", "size"):
        rules = [
            r["rule"] for r in spec["properties"][field]["x-kubernetes-validations"]
        ]
        assert rules == ["self == oldSelf"]


# status는 서브리소스다(spec 변경과 status 변경의 권한을 나눈다).
def test_status_subresource(
    workspace_crd: dict[str, Any], tenant_crd: dict[str, Any]
) -> None:
    for crd in (workspace_crd, tenant_crd):
        (version,) = crd["spec"]["versions"]
        assert version["subresources"] == {"status": {}}


# 사유 코드는 CRD에 enum이 없고 길이만 제한한다. 코드 값이 CRD의 maxLength 안에 들어야 status 쓰기가 거절되지 않는다.
@pytest.mark.parametrize(
    ("file_name", "reasons"),
    [("workspaces.yaml", WorkspaceReason), ("tenants.yaml", TenantReason)],
)
def test_reason_codes_fit_crd(file_name: str, reasons: type[StrEnum]) -> None:
    reason = _schema(_load(file_name))["properties"]["status"]["properties"]["reason"]
    assert "enum" not in reason
    assert all(len(r.value) <= reason["maxLength"] for r in reasons)


# 접속 URL 길이 한도가 코드와 같다. 다르면 operator의 status 쓰기가 거절되거나 모델 검증이 깨진다.
def test_status_url_max_length(workspace_crd: dict[str, Any]) -> None:
    url = _schema(workspace_crd)["properties"]["status"]["properties"]["url"]
    assert url == {"type": "string", "maxLength": WORKSPACE_URL_MAX_LENGTH}
