from typing import Any

import pytest

from src.models.job_models import JobSize, NotebookTemplate
from src.services import job_templates
from src.services.job_templates import (
    JOB_ID_LABEL,
    MANAGED_BY_LABEL,
    NOTEBOOK_WORK_DIR,
    build_notebook_manifests,
)

JOB_ID = "a" * 24


# 테스트용 매니페스트 생성. size만 바꿔 가며 쓴다.
def _build(size: JobSize = JobSize.SMALL) -> list[dict[str, Any]]:
    return build_notebook_manifests(
        job_id=JOB_ID,
        namespace="user-alice",
        name="my-notebook",
        template=NotebookTemplate(size=size),
    )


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
        assert metadata["labels"][MANAGED_BY_LABEL] == "k8s-lab-operator"
        assert metadata["labels"][JOB_ID_LABEL] == JOB_ID


# 프리셋 값: CPU·메모리는 requests = limits, PVC는 저장 용량.
@pytest.mark.parametrize(
    ("size", "cpu", "memory", "storage"),
    [
        (JobSize.SMALL, "500m", "1Gi", "5Gi"),
        (JobSize.MEDIUM, "1", "2Gi", "10Gi"),
        (JobSize.LARGE, "2", "4Gi", "20Gi"),
    ],
)
def test_preset_resources(size: JobSize, cpu: str, memory: str, storage: str) -> None:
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


# Deployment·Service selector는 job-id 라벨이고 Pod 라벨과 맞는다.
def test_selectors_match_pod_labels() -> None:
    manifests = _build()
    pod_labels = manifests[1]["spec"]["template"]["metadata"]["labels"]
    assert manifests[1]["spec"]["selector"]["matchLabels"] == {JOB_ID_LABEL: JOB_ID}
    assert manifests[2]["spec"]["selector"] == {JOB_ID_LABEL: JOB_ID}
    assert pod_labels[JOB_ID_LABEL] == JOB_ID
    assert manifests[2]["spec"]["type"] == "ClusterIP"


# 서버 이미지 상수가 latest면 생성 시점에 막는다.
def test_rejects_latest_image(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(job_templates, "NOTEBOOK_IMAGE", "quay.io/jupyter/x:latest")
    with pytest.raises(ValueError):
        _build()


# 리소스끼리 metadata dict를 공유하지 않는다(한 곳을 고쳐도 다른 리소스가 바뀌지 않게).
def test_metadata_not_shared() -> None:
    manifests = _build()
    manifests[0]["metadata"]["labels"]["extra"] = "x"
    assert "extra" not in manifests[1]["metadata"]["labels"]
