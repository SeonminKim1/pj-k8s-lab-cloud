from typing import Any, cast

import pytest
from kubernetes.client import CustomObjectsApi
from kubernetes.client.exceptions import ApiException

from src.models.workspace_models import (
    IDLE_STOPPED_GENERATION_ANNOTATION,
    WorkspaceDesiredState,
    WorkspacePhase,
    WorkspaceReason,
    WorkspaceSize,
    WorkspaceSpec,
    WorkspaceStatus,
    WorkspaceType,
)
from src.repository.workspace_repository import (
    NamespaceNotFound,
    NamespaceTerminating,
    WorkspaceAlreadyExists,
    WorkspaceNotFound,
    WorkspaceQuotaExceeded,
    WorkspaceQuotaNotReady,
    WorkspaceRepository,
)
from tests.k8s_fakes import FakeCustomObjectsApi, api_error

_SPEC = WorkspaceSpec(type=WorkspaceType.NOTEBOOK, size=WorkspaceSize.SMALL)
_TIMEOUT = 3.0


# API 서버가 돌려주는 Workspace 객체.
def _obj(name: str = "nb") -> dict[str, Any]:
    return {
        "metadata": {
            "name": name,
            "namespace": "user-alice",
            "uid": "uid-1",
            "generation": 1,
            "creationTimestamp": "2026-12-17T00:00:00Z",
        },
        "spec": {"type": "notebook", "size": "small", "desiredState": "Running"},
    }


@pytest.fixture
def api() -> FakeCustomObjectsApi:
    return FakeCustomObjectsApi()


@pytest.fixture
def repository(api: FakeCustomObjectsApi) -> WorkspaceRepository:
    return WorkspaceRepository(cast(CustomObjectsApi, api), _TIMEOUT)


# 생성: 네임스페이스는 user-{유저 ID}, Strict 필드 검증, 요청 타임아웃.
async def test_create_call(
    api: FakeCustomObjectsApi, repository: WorkspaceRepository
) -> None:
    api.set_result("create_namespaced_custom_object", _obj())

    workspace = await repository.create(owner_id="alice", name="nb", spec=_SPEC)

    assert workspace.name == "nb"
    method, kwargs = api.calls[0]
    assert method == "create_namespaced_custom_object"
    assert kwargs["namespace"] == "user-alice"
    assert kwargs["group"] == "k8slab.io"
    assert kwargs["version"] == "v1alpha1"
    assert kwargs["plural"] == "workspaces"
    assert kwargs["field_validation"] == "Strict"
    assert kwargs["_request_timeout"] == _TIMEOUT
    assert kwargs["body"]["metadata"] == {"name": "nb", "namespace": "user-alice"}
    assert kwargs["body"]["spec"]["desiredState"] == "Running"


# 생성 실패를 내부 예외로 바꾼다. 메시지는 k3s v1.35 실측 문구다.
@pytest.mark.parametrize(
    ("error", "expected"),
    [
        (
            api_error(409, 'workspaces.k8slab.io "nb" already exists'),
            WorkspaceAlreadyExists,
        ),
        (
            api_error(
                403,
                'workspaces.k8slab.io "nb" is forbidden: exceeded quota: q, requested: '
                "count/workspaces.k8slab.io=1, used: count/workspaces.k8slab.io=10, "
                "limited: count/workspaces.k8slab.io=10",
            ),
            WorkspaceQuotaExceeded,
        ),
        (
            api_error(
                403,
                'workspaces.k8slab.io "nb" is forbidden: status unknown for quota: q, '
                "resources: count/workspaces.k8slab.io",
            ),
            WorkspaceQuotaNotReady,
        ),
        (
            api_error(404, 'namespaces "user-alice" not found', kind="namespaces"),
            NamespaceNotFound,
        ),
        (
            api_error(
                403,
                'workspaces.k8slab.io "nb" is forbidden: unable to create new content '
                "in namespace user-alice because it is being terminated",
            ),
            NamespaceTerminating,
        ),
    ],
)
async def test_create_translates_errors(
    api: FakeCustomObjectsApi,
    repository: WorkspaceRepository,
    error: ApiException,
    expected: type[Exception],
) -> None:
    api.set_result("create_namespaced_custom_object", error)
    with pytest.raises(expected):
        await repository.create(owner_id="alice", name="nb", spec=_SPEC)


# 그 밖의 실패는 바꾸지 않고 올린다(전역 핸들러가 500).
@pytest.mark.parametrize(
    "error",
    [
        api_error(
            403, 'workspaces.k8slab.io is forbidden: User "x" cannot create resource'
        ),
        api_error(
            404, "the server could not find the requested resource", kind="workspaces"
        ),
        api_error(422, 'Workspace.k8slab.io "NB" is invalid'),
        api_error(500, "etcdserver: request timed out"),
        ApiException(status=403, reason="Forbidden"),  # 본문 없음
    ],
)
async def test_create_passes_other_errors(
    api: FakeCustomObjectsApi, repository: WorkspaceRepository, error: ApiException
) -> None:
    api.set_result("create_namespaced_custom_object", error)
    with pytest.raises(ApiException):
        await repository.create(owner_id="alice", name="nb", spec=_SPEC)


# 조회: 없으면 None, 정리 중이면 deleting.
async def test_get(api: FakeCustomObjectsApi, repository: WorkspaceRepository) -> None:
    deleting = _obj()
    deleting["metadata"]["deletionTimestamp"] = "2026-12-17T00:01:00Z"
    api.set_result("get_namespaced_custom_object", deleting, api_error(404))

    found = await repository.get("alice", "nb")
    missing = await repository.get("alice", "nb")

    assert found is not None and found.deleting is True
    assert missing is None
    assert api.calls[0][1]["namespace"] == "user-alice"
    assert api.calls[0][1]["name"] == "nb"


# 조회의 404 말고 다른 실패는 올린다.
async def test_get_passes_other_errors(
    api: FakeCustomObjectsApi, repository: WorkspaceRepository
) -> None:
    api.set_result("get_namespaced_custom_object", api_error(500))
    with pytest.raises(ApiException):
        await repository.get("alice", "nb")


# 목록: 유저 네임스페이스의 항목을 모델로 바꾼다.
async def test_list(api: FakeCustomObjectsApi, repository: WorkspaceRepository) -> None:
    api.set_result("list_namespaced_custom_object", {"items": [_obj("a"), _obj("b")]})

    workspaces = await repository.list("alice")

    assert [w.name for w in workspaces] == ["a", "b"]
    assert api.calls[0][1]["namespace"] == "user-alice"


# 원하는 상태 변경: spec.desiredState만 담은 merge patch. 없으면 WorkspaceNotFound.
async def test_set_desired_state(
    api: FakeCustomObjectsApi, repository: WorkspaceRepository
) -> None:
    api.set_result("patch_namespaced_custom_object", _obj(), api_error(404))

    await repository.set_desired_state(
        owner_id="alice", name="nb", desired_state=WorkspaceDesiredState.STOPPED
    )
    assert api.calls[0][1]["body"] == {"spec": {"desiredState": "Stopped"}}
    assert api.calls[0][1]["namespace"] == "user-alice"

    with pytest.raises(WorkspaceNotFound):
        await repository.set_desired_state(
            owner_id="alice", name="nb", desired_state=WorkspaceDesiredState.RUNNING
        )


# 삭제: Foreground 전파. 없으면 WorkspaceNotFound.
async def test_delete(
    api: FakeCustomObjectsApi, repository: WorkspaceRepository
) -> None:
    api.set_result(
        "delete_namespaced_custom_object", {"status": "Success"}, api_error(404)
    )

    await repository.delete("alice", "nb")
    assert api.calls[0][1]["propagation_policy"] == "Foreground"
    assert api.calls[0][1]["namespace"] == "user-alice"

    with pytest.raises(WorkspaceNotFound):
        await repository.delete("alice", "nb")


# status 서브리소스에 merge patch로 phase·reason·observedGeneration(쿠버네티스 표기)을 쓴다.
# 네임스페이스는 받은 값을 그대로 쓴다(유저 네임스페이스가 아닌 CR에도 쓴다).
async def test_patch_status(
    api: FakeCustomObjectsApi, repository: WorkspaceRepository
) -> None:
    api.set_result("patch_namespaced_custom_object_status", {})

    written = await repository.patch_status(
        namespace="team-a",
        name="nb",
        status=WorkspaceStatus(
            phase=WorkspacePhase.FAILED,
            reason=WorkspaceReason.TENANT_NOT_FOUND,
            observed_generation=3,
        ),
    )

    assert written is True
    method, kwargs = api.calls[0]
    assert method == "patch_namespaced_custom_object_status"
    assert kwargs["namespace"] == "team-a"
    assert kwargs["name"] == "nb"
    assert kwargs["plural"] == "workspaces"
    assert kwargs["_content_type"] == "application/merge-patch+json"
    assert kwargs["body"] == {
        "status": {
            "phase": "Failed",
            "reason": "tenant_not_found",
            "observedGeneration": 3,
            "url": None,
        }
    }


# reason이 None이면 null로 보내 지운다.
async def test_patch_status_clears_reason(
    api: FakeCustomObjectsApi, repository: WorkspaceRepository
) -> None:
    api.set_result("patch_namespaced_custom_object_status", {})
    await repository.patch_status(
        namespace="user-u1",
        name="nb",
        status=WorkspaceStatus(phase=WorkspacePhase.RUNNING, observed_generation=1),
    )
    assert api.calls[0][1]["body"]["status"]["reason"] is None


# CR이 없으면(반영 중 지워짐) False, 다른 실패는 올린다.
async def test_patch_status_missing_and_errors(
    api: FakeCustomObjectsApi, repository: WorkspaceRepository
) -> None:
    api.set_result(
        "patch_namespaced_custom_object_status", api_error(404), api_error(422)
    )
    status = WorkspaceStatus(phase=WorkspacePhase.PENDING)

    assert (
        await repository.patch_status(namespace="user-u1", name="nb", status=status)
    ) is False
    with pytest.raises(ApiException):
        await repository.patch_status(namespace="user-u1", name="nb", status=status)


# 유휴 자동 중지: 다시 읽은 resourceVersion을 조건으로 desiredState와 annotation을 한 merge patch로 쓴다.
async def test_stop_idle(
    api: FakeCustomObjectsApi, repository: WorkspaceRepository
) -> None:
    api.set_result("patch_namespaced_custom_object", _obj())

    stopped = await repository.stop_idle(
        namespace="user-alice", name="nb", resource_version="42", idle_generation=3
    )

    assert stopped is True
    method, kwargs = api.calls[0]
    assert method == "patch_namespaced_custom_object"
    assert kwargs["namespace"] == "user-alice"
    assert kwargs["name"] == "nb"
    assert kwargs["_request_timeout"] == _TIMEOUT
    assert kwargs["_content_type"] == "application/merge-patch+json"
    assert kwargs["body"] == {
        "metadata": {
            "resourceVersion": "42",
            "annotations": {IDLE_STOPPED_GENERATION_ANNOTATION: "3"},
        },
        "spec": {"desiredState": "Stopped"},
    }


# 그 사이 바뀌었으면(409) 또는 없으면(404) False. 그 밖의 실패는 올린다.
async def test_stop_idle_conflict_and_errors(
    api: FakeCustomObjectsApi, repository: WorkspaceRepository
) -> None:
    api.set_result(
        "patch_namespaced_custom_object",
        api_error(409),
        api_error(404),
        api_error(422),
    )
    args = {"namespace": "user-alice", "name": "nb", "resource_version": "42"}

    assert await repository.stop_idle(**args, idle_generation=3) is False
    assert await repository.stop_idle(**args, idle_generation=3) is False
    with pytest.raises(ApiException):
        await repository.stop_idle(**args, idle_generation=3)


# resourceVersion이 비어 있으면 조건 없는 patch가 되므로 보내지 않는다(유저 요청을 덮어쓸 수 있다).
async def test_stop_idle_requires_resource_version(
    api: FakeCustomObjectsApi, repository: WorkspaceRepository
) -> None:
    with pytest.raises(ValueError, match="resourceVersion"):
        await repository.stop_idle(
            namespace="user-alice", name="nb", resource_version="", idle_generation=3
        )
    assert api.calls == []
