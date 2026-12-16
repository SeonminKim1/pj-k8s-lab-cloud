"""`Workspace` → 쿠버네티스 매니페스트. 입력만으로 결과가 정해지는 순수 함수 모듈이다.

operator가 그대로 apply할 완성된 매니페스트(ownerReferences 포함)를 만든다.
타입을 추가하면 `WorkspaceType`, CRD enum, 이 모듈의 렌더러와 `_RENDERERS`를 함께 늘린다.
"""

from typing import Any, Protocol

from src.models.k8s_names import validate_image_ref
from src.models.workspace_models import (
    CRD_API_VERSION,
    SIZE_PRESETS,
    WORKSPACE_KIND,
    SizePreset,
    Workspace,
    WorkspaceDesiredState,
    WorkspaceType,
)

# 서버가 고정하는 JupyterLab 이미지. 날짜 태그라 내용이 바뀌지 않는다.
NOTEBOOK_IMAGE = "quay.io/jupyter/minimal-notebook:2026-12-07"
NOTEBOOK_PORT = 8888
# 작업 파일을 보존하는 PVC 마운트 위치(jovyan 홈 아래 work).
NOTEBOOK_WORK_DIR = "/home/jovyan/work"
# 이미지의 기본 사용자 jovyan(uid 1000, gid 100 users).
NOTEBOOK_UID = 1000
NOTEBOOK_FS_GROUP = 100

MANAGED_BY_LABEL = "app.kubernetes.io/managed-by"
MANAGED_BY_VALUE = "k8s-lab-operator"
# 소유 workspace 이름. 네임스페이스 안에서 유일하고, 옛 CR이 사라지기 전엔 같은 이름을
# 다시 쓸 수 없어 이전 리소스와 섞이지 않는다.
WORKSPACE_LABEL = "k8slab.io/workspace"


# 아래 헬퍼는 부를 때마다 새 dict를 만든다. 매니페스트 안에서 dict를 공유하지 않아,
# 한 곳을 고쳐도 다른 곳이 함께 바뀌지 않게 한다.


def _labels(workspace: Workspace) -> dict[str, str]:
    """operator가 붙이는 공통 라벨."""
    return {MANAGED_BY_LABEL: MANAGED_BY_VALUE, WORKSPACE_LABEL: workspace.name}


def _owner_references(workspace: Workspace) -> list[dict[str, Any]]:
    """소유 `Workspace`. Foreground 삭제에서 하위 리소스가 다 지워진 뒤에 CR이 사라지게 한다."""
    return [
        {
            "apiVersion": CRD_API_VERSION,
            "kind": WORKSPACE_KIND,
            "name": workspace.name,
            "uid": workspace.uid,
            "controller": True,
            "blockOwnerDeletion": True,
        }
    ]


def _metadata(workspace: Workspace) -> dict[str, Any]:
    """리소스 하나의 metadata(이름 = workspace 이름)."""
    return {
        "name": workspace.name,
        "namespace": workspace.namespace,
        "labels": _labels(workspace),
        "ownerReferences": _owner_references(workspace),
    }


def _selector(workspace: Workspace) -> dict[str, str]:
    """Deployment·Service가 Pod를 고르는 라벨."""
    return {WORKSPACE_LABEL: workspace.name}


def _compute(preset: SizePreset) -> dict[str, str]:
    """CPU·메모리 양. requests와 limits에 같은 값을 쓴다."""
    return {"cpu": preset.cpu, "memory": preset.memory}


def _replicas(workspace: Workspace) -> int:
    """중지는 replicas 0이다(리소스는 남겨 재시작을 빠르게)."""
    return 1 if workspace.spec.desired_state is WorkspaceDesiredState.RUNNING else 0


def build_notebook_manifests(workspace: Workspace) -> list[dict[str, Any]]:
    """notebook workspace의 매니페스트를 apply 순서(PVC → Deployment → Service)로 만든다."""
    # 서버 상수 실수(latest·태그 없음)를 여기서 잡는다.
    image = validate_image_ref(NOTEBOOK_IMAGE)
    preset = SIZE_PRESETS[workspace.spec.size]
    name = workspace.name

    pvc = {
        "apiVersion": "v1",
        "kind": "PersistentVolumeClaim",
        "metadata": _metadata(workspace),
        "spec": {
            "accessModes": ["ReadWriteOnce"],
            "resources": {"requests": {"storage": preset.storage}},
        },
    }

    # CPU·메모리는 requests = limits(과금 단위와 실제 할당을 맞춘다).
    deployment = {
        "apiVersion": "apps/v1",
        "kind": "Deployment",
        "metadata": _metadata(workspace),
        "spec": {
            "replicas": _replicas(workspace),
            # RWO PVC는 한 Pod만 붙으므로 이전 Pod가 내려간 뒤 새 Pod를 띄운다.
            "strategy": {"type": "Recreate"},
            "selector": {"matchLabels": _selector(workspace)},
            "template": {
                "metadata": {"labels": _labels(workspace)},
                "spec": {
                    # 유저 코드가 도는 Pod에 쿠버네티스 API 토큰을 넣지 않는다.
                    "automountServiceAccountToken": False,
                    "securityContext": {
                        "runAsNonRoot": True,
                        "runAsUser": NOTEBOOK_UID,
                        "fsGroup": NOTEBOOK_FS_GROUP,
                        "seccompProfile": {"type": "RuntimeDefault"},
                    },
                    "containers": [
                        {
                            "name": "notebook",
                            "image": image,
                            "ports": [{"name": "http", "containerPort": NOTEBOOK_PORT}],
                            "resources": {
                                "requests": _compute(preset),
                                "limits": _compute(preset),
                            },
                            "securityContext": {
                                "allowPrivilegeEscalation": False,
                                "capabilities": {"drop": ["ALL"]},
                            },
                            # /api는 토큰 없이 응답한다. Ready가 running·과금 시작의 기준이다.
                            "readinessProbe": {
                                "httpGet": {"path": "/api", "port": NOTEBOOK_PORT},
                                "initialDelaySeconds": 5,
                                "periodSeconds": 5,
                            },
                            "volumeMounts": [
                                {"name": "work", "mountPath": NOTEBOOK_WORK_DIR}
                            ],
                        }
                    ],
                    "volumes": [
                        {"name": "work", "persistentVolumeClaim": {"claimName": name}}
                    ],
                },
            },
        },
    }

    service = {
        "apiVersion": "v1",
        "kind": "Service",
        "metadata": _metadata(workspace),
        "spec": {
            "type": "ClusterIP",
            "selector": _selector(workspace),
            "ports": [
                {"name": "http", "port": NOTEBOOK_PORT, "targetPort": NOTEBOOK_PORT}
            ],
        },
    }

    return [pvc, deployment, service]


class _Renderer(Protocol):
    """타입별 렌더러 모양."""

    def __call__(self, workspace: Workspace) -> list[dict[str, Any]]: ...


# 타입 → 렌더러. reconcile 흐름은 타입을 모르고 이 표만 거친다.
_RENDERERS: dict[WorkspaceType, _Renderer] = {
    WorkspaceType.NOTEBOOK: build_notebook_manifests,
}


def build_manifests(workspace: Workspace) -> list[dict[str, Any]]:
    """workspace의 타입에 맞는 렌더러로 매니페스트를 만든다(apply 순서)."""
    return _RENDERERS[workspace.spec.type](workspace)
