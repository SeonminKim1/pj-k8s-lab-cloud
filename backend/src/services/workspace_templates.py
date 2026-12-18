"""`Workspace` → 쿠버네티스 매니페스트. 입력만으로 결과가 정해지는 순수 함수 모듈이다.

operator가 그대로 apply할 완성된 매니페스트(ownerReferences 포함)를 만든다.
타입을 추가하면 `WorkspaceType`, CRD enum, 이 모듈의 렌더러와 `_RENDERERS`를 함께 늘린다.
"""

import base64
from typing import Any, Protocol

from src.models.k8s_names import MANAGED_BY_LABEL, OPERATOR_NAME, validate_image_ref
from src.models.workspace_models import (
    CRD_API_VERSION,
    SIZE_PRESETS,
    WORKSPACE_KIND,
    SizePreset,
    Workspace,
    WorkspaceDesiredState,
    WorkspaceType,
)
from src.services.workspace_access import (
    TOKEN_SECRET_KEY,
    WorkspaceAccess,
    token_hash,
)

# 서버가 고정하는 JupyterLab 이미지. 날짜 태그라 내용이 바뀌지 않는다.
NOTEBOOK_IMAGE = "quay.io/jupyter/minimal-notebook:2026-12-07"
NOTEBOOK_PORT = 8888
# 작업 파일을 보존하는 PVC 마운트 위치(jovyan 홈 아래 work).
NOTEBOOK_WORK_DIR = "/home/jovyan/work"
# 이미지의 기본 사용자 jovyan(uid 1000, gid 100 users).
NOTEBOOK_UID = 1000
NOTEBOOK_FS_GROUP = 100

# 소유 workspace 이름. 네임스페이스 안에서 유일하고, 옛 CR이 사라지기 전엔 같은 이름을
# 다시 쓸 수 없어 이전 리소스와 섞이지 않는다.
WORKSPACE_LABEL = "k8slab.io/workspace"
# Pod template에 다는 토큰 해시. 토큰이 바뀌면 Pod를 다시 띄운다(환경 변수는 시작 때만 읽힌다).
TOKEN_HASH_ANNOTATION = "k8slab.io/token-hash"
# Jupyter가 토큰을 읽는 환경 변수. 값은 Secret 참조로만 넘긴다(Pod spec에 원문 금지).
JUPYTER_TOKEN_ENV = "JUPYTER_TOKEN"
# k3s 기본 Ingress 컨트롤러.
INGRESS_CLASS = "traefik"


# 아래 헬퍼는 부를 때마다 새 dict를 만든다. 매니페스트 안에서 dict를 공유하지 않아,
# 한 곳을 고쳐도 다른 곳이 함께 바뀌지 않게 한다.


def _labels(workspace: Workspace) -> dict[str, str]:
    """operator가 붙이는 공통 라벨."""
    return {MANAGED_BY_LABEL: OPERATOR_NAME, WORKSPACE_LABEL: workspace.name}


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


def _token_secret(workspace: Workspace, token: str) -> dict[str, Any]:
    """노트북 토큰 Secret. 토큰 원문은 여기(`data`)에만 들어간다.

    `stringData`는 쓰지 않는다(쓰기 전용이라 server-side apply의 필드 소유가 `data.token`과 어긋난다).
    """
    return {
        "apiVersion": "v1",
        "kind": "Secret",
        "metadata": _metadata(workspace),
        "type": "Opaque",
        "data": {TOKEN_SECRET_KEY: base64.b64encode(token.encode()).decode()},
    }


def _ingress(workspace: Workspace, host: str, port_name: str) -> dict[str, Any]:
    """호스트 하나의 모든 경로를 같은 이름 Service로 보낸다. TLS는 배포 단계에서 붙인다."""
    return {
        "apiVersion": "networking.k8s.io/v1",
        "kind": "Ingress",
        "metadata": _metadata(workspace),
        "spec": {
            "ingressClassName": INGRESS_CLASS,
            "rules": [
                {
                    "host": host,
                    "http": {
                        "paths": [
                            {
                                "path": "/",
                                "pathType": "Prefix",
                                "backend": {
                                    "service": {
                                        "name": workspace.name,
                                        "port": {"name": port_name},
                                    }
                                },
                            }
                        ]
                    },
                }
            ],
        },
    }


def build_notebook_manifests(
    workspace: Workspace, *, access: WorkspaceAccess
) -> list[dict[str, Any]]:
    """notebook workspace의 매니페스트를 apply 순서(PVC → Secret → Deployment → Service → Ingress)로 만든다.

    Secret이 Deployment보다 먼저다(없으면 Pod가 `CreateContainerConfigError`). 토큰 `""`은 삭제 흐름 전용이다.
    """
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
                "metadata": {
                    "labels": _labels(workspace),
                    "annotations": {TOKEN_HASH_ANNOTATION: token_hash(access.token)},
                },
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
                            # 토큰은 Secret 참조로만 넘긴다. describe에도 참조만 보인다.
                            "env": [
                                {
                                    "name": JUPYTER_TOKEN_ENV,
                                    "valueFrom": {
                                        "secretKeyRef": {
                                            "name": name,
                                            "key": TOKEN_SECRET_KEY,
                                        }
                                    },
                                }
                            ],
                            "resources": {
                                "requests": _compute(preset),
                                "limits": _compute(preset),
                            },
                            "securityContext": {
                                "allowPrivilegeEscalation": False,
                                "capabilities": {"drop": ["ALL"]},
                            },
                            # /api는 토큰 없이 응답한다. Ready가 running·과금 시작의 기준이다.
                            # Jupyter는 몇 초 안에 뜬다. 자주 봐서 Ready를 빨리 알린다(요청 하나는 가볍다).
                            "readinessProbe": {
                                "httpGet": {"path": "/api", "port": NOTEBOOK_PORT},
                                "initialDelaySeconds": 1,
                                "periodSeconds": 2,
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

    return [
        pvc,
        _token_secret(workspace, access.token),
        deployment,
        service,
        _ingress(workspace, access.host, "http"),
    ]


class _Renderer(Protocol):
    """타입별 렌더러 모양."""

    def __call__(
        self, workspace: Workspace, *, access: WorkspaceAccess
    ) -> list[dict[str, Any]]: ...


# 타입 → 렌더러. reconcile 흐름은 타입을 모르고 이 표만 거친다.
_RENDERERS: dict[WorkspaceType, _Renderer] = {
    WorkspaceType.NOTEBOOK: build_notebook_manifests,
}


def build_manifests(
    workspace: Workspace, *, access: WorkspaceAccess
) -> list[dict[str, Any]]:
    """workspace의 타입에 맞는 렌더러로 매니페스트를 만든다(apply 순서). access는 접속 호스트와 토큰이다."""
    return _RENDERERS[workspace.spec.type](workspace, access=access)
