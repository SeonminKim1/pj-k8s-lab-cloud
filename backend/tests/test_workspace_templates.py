import base64
import json
from datetime import UTC, datetime
from typing import Any

import pytest

from src.models.workspace_models import (
    Workspace,
    WorkspaceDesiredState,
    WorkspaceSize,
    WorkspaceSpec,
    WorkspaceType,
)
from src.services import workspace_templates
from src.services.workspace_access import WorkspaceAccess, new_token, token_hash
from src.services.workspace_templates import (
    MANAGED_BY_LABEL,
    NOTEBOOK_WORK_DIR,
    TOKEN_HASH_ANNOTATION,
    WORKSPACE_LABEL,
    build_manifests,
)

UID = "3f1c2d4e-0000-4000-8000-000000000001"
HOST = "w0123456789abcdef.127.0.0.1.sslip.io"
TOKEN = new_token()
_KINDS = ["PersistentVolumeClaim", "Secret", "Deployment", "Service", "Ingress"]


# 테스트용 Workspace. size·desiredState만 바꿔 가며 쓴다.
def _workspace(
    size: WorkspaceSize = WorkspaceSize.SMALL,
    desired_state: WorkspaceDesiredState = WorkspaceDesiredState.RUNNING,
) -> Workspace:
    return Workspace(
        name="my-notebook",
        namespace="user-alice",
        uid=UID,
        generation=1,
        created_at=datetime(2026, 12, 17, tzinfo=UTC),
        deleting=False,
        spec=WorkspaceSpec(
            type=WorkspaceType.NOTEBOOK, size=size, desired_state=desired_state
        ),
    )


# 테스트용 매니페스트 생성.
def _build(
    size: WorkspaceSize = WorkspaceSize.SMALL,
    desired_state: WorkspaceDesiredState = WorkspaceDesiredState.RUNNING,
) -> list[dict[str, Any]]:
    return build_manifests(
        _workspace(size, desired_state), access=WorkspaceAccess(host=HOST, token=TOKEN)
    )


def _kind(manifests: list[dict[str, Any]], kind: str) -> dict[str, Any]:
    """kind로 매니페스트 하나를 꺼낸다."""
    (manifest,) = [m for m in manifests if m["kind"] == kind]
    return manifest


# Deployment의 notebook 컨테이너를 꺼낸다.
def _container(manifests: list[dict[str, Any]]) -> dict[str, Any]:
    return _kind(manifests, "Deployment")["spec"]["template"]["spec"]["containers"][0]


# apply 순서는 PVC → Secret → Deployment → Service → Ingress(Secret이 Deployment보다 먼저).
def test_order() -> None:
    assert [m["kind"] for m in _build()] == _KINDS


# 모든 리소스 이름·네임스페이스·공통 라벨이 같다.
def test_common_metadata() -> None:
    for manifest in _build():
        metadata = manifest["metadata"]
        assert metadata["name"] == "my-notebook"
        assert metadata["namespace"] == "user-alice"
        assert metadata["labels"] == {
            MANAGED_BY_LABEL: "k8slab-operator",
            WORKSPACE_LABEL: "my-notebook",
        }


# 모든 리소스가 소유 Workspace를 ownerReferences로 가리킨다(Foreground 삭제를 막는다).
def test_owner_references() -> None:
    for manifest in _build():
        assert manifest["metadata"]["ownerReferences"] == [
            {
                "apiVersion": "k8slab.io/v1alpha1",
                "kind": "Workspace",
                "name": "my-notebook",
                "uid": UID,
                "controller": True,
                "blockOwnerDeletion": True,
            }
        ]


# 원하는 상태가 Running이면 replicas 1, Stopped면 0(리소스는 그대로 만든다).
@pytest.mark.parametrize(
    ("desired_state", "replicas"),
    [(WorkspaceDesiredState.RUNNING, 1), (WorkspaceDesiredState.STOPPED, 0)],
)
def test_replicas_follow_desired_state(
    desired_state: WorkspaceDesiredState, replicas: int
) -> None:
    manifests = _build(desired_state=desired_state)
    assert [m["kind"] for m in manifests] == _KINDS
    assert _kind(manifests, "Deployment")["spec"]["replicas"] == replicas


# 프리셋 값: CPU·메모리는 requests = limits, PVC는 저장 용량.
@pytest.mark.parametrize(
    ("size", "cpu", "memory", "storage"),
    [
        (WorkspaceSize.SMALL, "500m", "1Gi", "5Gi"),
        (WorkspaceSize.MEDIUM, "1", "2Gi", "10Gi"),
        (WorkspaceSize.LARGE, "2", "4Gi", "20Gi"),
    ],
)
def test_preset_resources(
    size: WorkspaceSize, cpu: str, memory: str, storage: str
) -> None:
    manifests = _build(size)
    resources = _container(manifests)["resources"]
    expected = {"cpu": cpu, "memory": memory}
    assert resources["requests"] == expected
    assert resources["limits"] == expected
    pvc = _kind(manifests, "PersistentVolumeClaim")
    assert pvc["spec"]["resources"]["requests"]["storage"] == storage


# 보안 기본값: non-root, 권한 상승 금지, capabilities 모두 drop, seccomp.
def test_security_defaults() -> None:
    manifests = _build()
    pod_spec = _kind(manifests, "Deployment")["spec"]["template"]["spec"]
    assert pod_spec["automountServiceAccountToken"] is False
    assert pod_spec["securityContext"]["runAsNonRoot"] is True
    assert pod_spec["securityContext"]["runAsUser"] == 1000  # jovyan
    assert pod_spec["securityContext"]["fsGroup"] == 100  # PVC 쓰기
    assert pod_spec["securityContext"]["seccompProfile"] == {"type": "RuntimeDefault"}
    container_security = _container(manifests)["securityContext"]
    assert container_security["allowPrivilegeEscalation"] is False
    assert container_security["capabilities"]["drop"] == ["ALL"]


# readinessProbe는 토큰 없이 응답하는 /api를 본다.
def test_readiness_probe() -> None:
    probe = _container(_build())["readinessProbe"]
    assert probe["httpGet"] == {"path": "/api", "port": 8888}


# PVC를 작업 폴더에 마운트하고, Deployment는 Recreate로 Pod를 교체한다.
def test_pvc_mount_and_recreate() -> None:
    manifests = _build()
    deployment_spec = _kind(manifests, "Deployment")["spec"]
    assert deployment_spec["strategy"] == {"type": "Recreate"}
    volume = deployment_spec["template"]["spec"]["volumes"][0]
    assert volume["persistentVolumeClaim"]["claimName"] == "my-notebook"
    mount = _container(manifests)["volumeMounts"][0]
    assert mount == {"name": volume["name"], "mountPath": NOTEBOOK_WORK_DIR}


# Deployment·Service selector는 workspace 라벨이고 Pod 라벨과 맞는다.
def test_selectors_match_pod_labels() -> None:
    manifests = _build()
    deployment = _kind(manifests, "Deployment")
    service = _kind(manifests, "Service")
    pod_labels = deployment["spec"]["template"]["metadata"]["labels"]
    selector = {WORKSPACE_LABEL: "my-notebook"}
    assert deployment["spec"]["selector"]["matchLabels"] == selector
    assert service["spec"]["selector"] == selector
    assert pod_labels[WORKSPACE_LABEL] == "my-notebook"
    assert service["spec"]["type"] == "ClusterIP"


# 서버 이미지 상수가 latest면 생성 시점에 막는다.
def test_rejects_latest_image(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(
        workspace_templates, "NOTEBOOK_IMAGE", "quay.io/jupyter/x:latest"
    )
    with pytest.raises(ValueError):
        _build()


# 리소스끼리 metadata dict를 공유하지 않는다(한 곳을 고쳐도 다른 리소스가 바뀌지 않게).
def test_metadata_not_shared() -> None:
    manifests = _build()
    manifests[0]["metadata"]["labels"]["extra"] = "x"
    manifests[0]["metadata"]["ownerReferences"][0]["extra"] = "x"
    assert "extra" not in manifests[1]["metadata"]["labels"]
    assert "extra" not in manifests[1]["metadata"]["ownerReferences"][0]


# --- 접속(domain-workspace-notebook) ---


# 토큰 Secret: data(base64)의 `token` 하나. stringData는 쓰지 않는다.
def test_token_secret() -> None:
    secret = _kind(_build(), "Secret")
    assert secret["type"] == "Opaque"
    assert secret["data"] == {"token": base64.b64encode(TOKEN.encode()).decode()}
    assert "stringData" not in secret


# 컨테이너는 토큰을 Secret 참조로만 받고, Pod template에는 해시만 단다.
def test_token_env_and_hash() -> None:
    manifests = _build()
    assert _container(manifests)["env"] == [
        {
            "name": "JUPYTER_TOKEN",
            "valueFrom": {"secretKeyRef": {"name": "my-notebook", "key": "token"}},
        }
    ]
    template = _kind(manifests, "Deployment")["spec"]["template"]
    assert template["metadata"]["annotations"] == {
        TOKEN_HASH_ANNOTATION: token_hash(TOKEN)
    }


# 토큰 원문(과 그 base64)은 Secret 말고 어디에도 없다(Deployment·Pod spec·Service·Ingress·PVC).
def test_token_only_in_secret() -> None:
    encoded = base64.b64encode(TOKEN.encode()).decode()
    for manifest in _build():
        if manifest["kind"] == "Secret":
            continue
        text = json.dumps(manifest)
        assert TOKEN not in text, manifest["kind"]
        assert encoded not in text, manifest["kind"]


# 토큰이 바뀌면 annotation이 바뀐다(Pod가 다시 뜬다). 같으면 그대로다.
def test_hash_changes_with_token() -> None:
    def hash_of(token: str) -> str:
        manifests = build_manifests(
            _workspace(), access=WorkspaceAccess(host=HOST, token=token)
        )
        template = _kind(manifests, "Deployment")["spec"]["template"]
        return template["metadata"]["annotations"][TOKEN_HASH_ANNOTATION]

    other = new_token()
    assert hash_of(TOKEN) == hash_of(TOKEN)
    assert hash_of(TOKEN) != hash_of(other)


# Ingress: traefik, 호스트 하나의 `/` 전체를 Service의 http 포트로. TLS는 없다.
def test_ingress() -> None:
    ingress = _kind(_build(), "Ingress")
    assert ingress["spec"] == {
        "ingressClassName": "traefik",
        "rules": [
            {
                "host": HOST,
                "http": {
                    "paths": [
                        {
                            "path": "/",
                            "pathType": "Prefix",
                            "backend": {
                                "service": {
                                    "name": "my-notebook",
                                    "port": {"name": "http"},
                                }
                            },
                        }
                    ]
                },
            }
        ],
    }
    service_ports = _kind(_build(), "Service")["spec"]["ports"]
    assert [p["name"] for p in service_ports] == ["http"]


# 삭제 흐름 계약: 빈 토큰도 렌더링되고 kind·이름은 같다.
def test_empty_token_for_cleanup() -> None:
    manifests = build_manifests(_workspace(), access=WorkspaceAccess(host=HOST))
    assert [(m["kind"], m["metadata"]["name"]) for m in manifests] == [
        (kind, "my-notebook") for kind in _KINDS
    ]
