from datetime import UTC, datetime
from typing import Any

import pytest
from pydantic import ValidationError

from src.models.workspace_models import (
    CRD_API_VERSION,
    IDLE_STOPPED_GENERATION_ANNOTATION,
    SIZE_PRESETS,
    Workspace,
    WorkspaceDesiredState,
    WorkspacePhase,
    WorkspaceReason,
    WorkspaceSize,
    WorkspaceSpec,
    WorkspaceStatus,
    WorkspaceType,
    build_workspace_body,
)


# 테스트용 쿠버네티스 Workspace 객체. 각 테스트가 필요한 값만 덮어쓴다.
def _k8s_object(**metadata_overrides: Any) -> dict[str, Any]:
    metadata: dict[str, Any] = {
        "name": "my-notebook",
        "namespace": "user-alice",
        "uid": "3f1c2d4e-0000-4000-8000-000000000001",
        "generation": 2,
        "creationTimestamp": "2026-12-17T01:02:03Z",
        "resourceVersion": "12345",
        "managedFields": [],  # 모델에 없는 필드는 무시한다
    }
    metadata.update(metadata_overrides)
    return {
        "apiVersion": CRD_API_VERSION,
        "kind": "Workspace",
        "metadata": metadata,
        "spec": {"type": "notebook", "size": "small", "desiredState": "Stopped"},
        "status": {
            "phase": "Failed",
            "reason": "QuotaExceeded",
            "observedGeneration": 2,
            "url": "http://w0123456789abcdef.127.0.0.1.sslip.io:8080/",
            "extra": "ignored",
        },
    }


# 쿠버네티스 객체를 모델로 바꾼다. 표기(camelCase)·시각·모르는 필드를 처리한다.
def test_from_k8s() -> None:
    workspace = Workspace.from_k8s(_k8s_object())

    assert workspace.name == "my-notebook"
    assert workspace.namespace == "user-alice"
    assert workspace.uid == "3f1c2d4e-0000-4000-8000-000000000001"
    assert workspace.generation == 2
    assert workspace.resource_version == "12345"
    assert workspace.idle_stopped_generation is None
    assert workspace.created_at == datetime(2026, 12, 17, 1, 2, 3, tzinfo=UTC)
    assert workspace.deleting is False
    assert workspace.deletion_timestamp is None
    assert workspace.spec == WorkspaceSpec(
        type=WorkspaceType.NOTEBOOK,
        size=WorkspaceSize.SMALL,
        desired_state=WorkspaceDesiredState.STOPPED,
    )
    assert workspace.status.phase is WorkspacePhase.FAILED
    assert workspace.status.reason == "QuotaExceeded"
    assert workspace.status.observed_generation == 2
    assert workspace.status.url == "http://w0123456789abcdef.127.0.0.1.sslip.io:8080/"


# status를 쓸 때 url도 쿠버네티스 표기로 나가고, None이면 null(merge patch로 지움)이다.
def test_status_dump_includes_url() -> None:
    status = WorkspaceStatus(phase=WorkspacePhase.RUNNING, url="http://h/")
    assert status.model_dump(mode="json", by_alias=True) == {
        "phase": "Running",
        "reason": None,
        "observedGeneration": None,
        "url": "http://h/",
    }
    assert WorkspaceStatus().model_dump(mode="json", by_alias=True)["url"] is None


# deletionTimestamp가 있으면 정리 중이다.
def test_from_k8s_deleting() -> None:
    obj = _k8s_object(deletionTimestamp="2026-12-17T01:05:00Z")
    workspace = Workspace.from_k8s(obj)
    assert workspace.deleting is True
    # 삭제로 닫는 사용 구간의 끝 시각이다(UTC aware).
    assert workspace.deletion_timestamp == datetime(2026, 12, 17, 1, 5, tzinfo=UTC)


# operator가 아직 status를 쓰지 않았으면(없음·null) 모든 status 값이 None이다.
@pytest.mark.parametrize("status", [None, "missing"])
def test_from_k8s_without_status(status: str | None) -> None:
    obj = _k8s_object()
    if status == "missing":
        del obj["status"]
    else:
        obj["status"] = None

    workspace = Workspace.from_k8s(obj)

    assert workspace.status.phase is None
    assert workspace.status.reason is None
    assert workspace.status.observed_generation is None
    assert workspace.status.url is None


# spec에 desiredState가 없으면 Running이다(CRD 기본값과 같다).
def test_spec_default_desired_state() -> None:
    spec = WorkspaceSpec.model_validate({"type": "notebook", "size": "large"})
    assert spec.desired_state is WorkspaceDesiredState.RUNNING


# 목록에 없는 값은 거절한다(CRD enum과 같은 목록).
@pytest.mark.parametrize(
    "spec",
    [
        {"type": "web", "size": "small"},
        {"type": "notebook", "size": "xlarge"},
        {"type": "notebook", "size": "small", "desiredState": "running"},
    ],
)
def test_spec_rejects_unknown_values(spec: dict[str, str]) -> None:
    with pytest.raises(ValidationError):
        WorkspaceSpec.model_validate(spec)


# spec은 쿠버네티스 표기로 나간다.
def test_spec_to_k8s() -> None:
    spec = WorkspaceSpec(type=WorkspaceType.NOTEBOOK, size=WorkspaceSize.MEDIUM)
    assert spec.to_k8s() == {
        "type": "notebook",
        "size": "medium",
        "desiredState": "Running",
    }


# 생성 요청 본문.
def test_build_workspace_body() -> None:
    spec = WorkspaceSpec(type=WorkspaceType.NOTEBOOK, size=WorkspaceSize.SMALL)
    body = build_workspace_body(name="nb", namespace="user-alice", spec=spec)
    assert body == {
        "apiVersion": "k8slab.io/v1alpha1",
        "kind": "Workspace",
        "metadata": {"name": "nb", "namespace": "user-alice"},
        "spec": {"type": "notebook", "size": "small", "desiredState": "Running"},
    }


# 소유자 유저 ID는 네임스페이스에서 user- 를 뗀 값이다.
def test_owner_id() -> None:
    assert Workspace.from_k8s(_k8s_object()).owner_id == "alice"


# 유저 네임스페이스가 아니면 소유자를 알 수 없다.
@pytest.mark.parametrize("namespace", ["kube-system", "user-", "user-Alice"])
def test_owner_id_invalid_namespace(namespace: str) -> None:
    workspace = Workspace.from_k8s(_k8s_object(namespace=namespace))
    with pytest.raises(ValueError):
        _ = workspace.owner_id


# 모든 크기에 프리셋이 있다.
def test_size_presets_cover_all_sizes() -> None:
    assert set(SIZE_PRESETS) == set(WorkspaceSize)


# 실패 사유 코드는 SPEC "실패 사유 코드" 표의 여섯 값이다(CRD 길이 제한은 `test_crd_schema.py`).
def test_workspace_reasons() -> None:
    assert [r.value for r in WorkspaceReason] == [
        "quota_exceeded",
        "image_pull_failed",
        "crash_loop",
        "unschedulable",
        "invalid_manifest",
        "tenant_not_found",
    ]


# resourceVersion이 없는 객체(테스트·가짜가 만든 것)도 읽는다. 조건부 patch에는 쓸 수 없는 빈 값이다.
def test_from_k8s_without_resource_version() -> None:
    obj = _k8s_object()
    del obj["metadata"]["resourceVersion"]
    assert Workspace.from_k8s(obj).resource_version == ""


# 유휴 자동 중지 annotation은 ASCII 숫자만 정수로 읽고, 그 밖은 None이다(손으로 고친 값을 믿지 않는다).
@pytest.mark.parametrize(
    ("value", "expected"),
    [
        ("3", 3),
        ("10", 10),
        ("abc", None),
        ("", None),
        (" 3", None),
        ("-1", None),
        ("٣", None),
    ],
)
def test_idle_stopped_generation(value: str, expected: int | None) -> None:
    obj = _k8s_object(
        annotations={IDLE_STOPPED_GENERATION_ANNOTATION: value, "other": "x"}
    )
    assert Workspace.from_k8s(obj).idle_stopped_generation == expected


# 유휴 자동 중지: desiredState가 Stopped이고 annotation이 지금 generation과 같을 때만이다(SPEC "중지 사유와 metering").
@pytest.mark.parametrize(
    ("desired_state", "annotation", "expected"),
    [
        ("Stopped", "2", True),
        # 유저가 다시 시작·중지해 generation이 올랐다(옛 annotation).
        ("Stopped", "1", False),
        ("Running", "2", False),
        ("Stopped", None, False),
    ],
)
def test_idle_stopped(
    desired_state: str, annotation: str | None, expected: bool
) -> None:
    obj = _k8s_object(
        annotations={}
        if annotation is None
        else {IDLE_STOPPED_GENERATION_ANNOTATION: annotation}
    )
    obj["spec"]["desiredState"] = desired_state
    assert Workspace.from_k8s(obj).idle_stopped is expected
