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
from src.services.workspace_templates import (
    MANAGED_BY_LABEL,
    NOTEBOOK_WORK_DIR,
    WORKSPACE_LABEL,
    build_manifests,
)

UID = "3f1c2d4e-0000-4000-8000-000000000001"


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
    return build_manifests(_workspace(size, desired_state))


# Deployment의 notebook 컨테이너를 꺼낸다.
def _container(manifests: list[dict[str, Any]]) -> dict[str, Any]:
    return manifests[1]["spec"]["template"]["spec"]["containers"][0]


# apply 순서는 PVC → Deployment → Service.
def test_order() -> None:
    assert [m["kind"] for m in _build()] == [
        "PersistentVolumeClaim",
        "Deployment",
        "Service",
    ]


# 세 리소스 모두 이름·네임스페이스·공통 라벨이 같다.
def test_common_metadata() -> None:
    for manifest in _build():
        metadata = manifest["metadata"]
        assert metadata["name"] == "my-notebook"
        assert metadata["namespace"] == "user-alice"
        assert metadata["labels"] == {
            MANAGED_BY_LABEL: "k8s-lab-operator",
            WORKSPACE_LABEL: "my-notebook",
        }


# 세 리소스 모두 소유 Workspace를 ownerReferences로 가리킨다(Foreground 삭제를 막는다).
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
    assert [m["kind"] for m in manifests] == [
        "PersistentVolumeClaim",
        "Deployment",
        "Service",
    ]
    assert manifests[1]["spec"]["replicas"] == replicas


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
    assert manifests[0]["spec"]["resources"]["requests"]["storage"] == storage


# 보안 기본값: non-root, 권한 상승 금지, capabilities 모두 drop, seccomp.
def test_security_defaults() -> None:
    manifests = _build()
    pod_spec = manifests[1]["spec"]["template"]["spec"]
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
    deployment_spec = manifests[1]["spec"]
    assert deployment_spec["strategy"] == {"type": "Recreate"}
    volume = deployment_spec["template"]["spec"]["volumes"][0]
    assert volume["persistentVolumeClaim"]["claimName"] == "my-notebook"
    mount = _container(manifests)["volumeMounts"][0]
    assert mount == {"name": volume["name"], "mountPath": NOTEBOOK_WORK_DIR}


# Deployment·Service selector는 workspace 라벨이고 Pod 라벨과 맞는다.
def test_selectors_match_pod_labels() -> None:
    manifests = _build()
    pod_labels = manifests[1]["spec"]["template"]["metadata"]["labels"]
    selector = {WORKSPACE_LABEL: "my-notebook"}
    assert manifests[1]["spec"]["selector"]["matchLabels"] == selector
    assert manifests[2]["spec"]["selector"] == selector
    assert pod_labels[WORKSPACE_LABEL] == "my-notebook"
    assert manifests[2]["spec"]["type"] == "ClusterIP"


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
