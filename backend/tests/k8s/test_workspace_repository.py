"""WorkspaceRepository를 실제 클러스터에 붙여 확인한다(Quota 동시 생성 포함)."""

import asyncio

import pytest
from kubernetes import client

from src.models.workspace_models import (
    CRD_GROUP,
    CRD_VERSION,
    IDLE_STOPPED_GENERATION_ANNOTATION,
    WORKSPACE_PLURAL,
    WorkspaceDesiredState,
    WorkspaceSize,
    WorkspaceSpec,
    WorkspaceType,
)
from src.repository.workspace_repository import (
    NamespaceNotFound,
    NamespaceTerminating,
    WorkspaceAlreadyExists,
    WorkspaceNotFound,
    WorkspaceQuotaExceeded,
    WorkspaceRepository,
)
from tests.k8s.conftest import new_test_name

_SPEC = WorkspaceSpec(type=WorkspaceType.NOTEBOOK, size=WorkspaceSize.SMALL)
# 정리 중 상태를 재현하려고 붙이는 더미 finalizer. 테스트가 끝나면 뗀다.
_HOLD_FINALIZER = "k8slab.io/test-hold"


@pytest.fixture
def repository(custom_api: client.CustomObjectsApi) -> WorkspaceRepository:
    return WorkspaceRepository(custom_api, 5.0)


async def _wait_until_gone(
    repository: WorkspaceRepository, user_id: str, name: str
) -> None:
    """Foreground 삭제는 GC가 finalizer를 떼야 끝나므로 잠깐 기다린다(최대 10초)."""
    for _ in range(50):
        if await repository.get(user_id, name) is None:
            return
        await asyncio.sleep(0.2)
    pytest.fail(f"{name}이 10초 안에 지워지지 않았다")


# 만들기·조회·목록·원하는 상태 변경·삭제가 실제 클러스터에서 된다.
async def test_round_trip(
    repository: WorkspaceRepository, namespace: str, user_id: str
) -> None:
    created = await repository.create(owner_id=user_id, name="nb", spec=_SPEC)
    assert created.namespace == namespace
    assert created.owner_id == user_id
    assert created.spec.desired_state is WorkspaceDesiredState.RUNNING
    assert created.status.phase is None  # operator가 아직 없다

    found = await repository.get(user_id, "nb")
    assert found is not None and found.uid == created.uid and not found.deleting
    assert [w.name for w in await repository.list(user_id)] == ["nb"]

    stopped = await repository.set_desired_state(
        owner_id=user_id, name="nb", desired_state=WorkspaceDesiredState.STOPPED
    )
    assert stopped.spec.desired_state is WorkspaceDesiredState.STOPPED
    assert stopped.generation == created.generation + 1

    await repository.delete(user_id, "nb")
    await _wait_until_gone(repository, user_id, "nb")


# 유휴 자동 중지의 조건부 patch: 읽은 뒤 CR이 바뀌었으면 API 서버가 409로 거절하고 CR은 그대로다.
# 맞는 resourceVersion이면 desiredState와 annotation이 함께 바뀌고 generation이 정확히 1 오른다.
async def test_stop_idle_is_conditional(
    repository: WorkspaceRepository,
    custom_api: client.CustomObjectsApi,
    namespace: str,
    user_id: str,
) -> None:
    created = await repository.create(owner_id=user_id, name="nb", spec=_SPEC)
    stale = created.resource_version
    # 판정 뒤 누군가 CR을 바꾼 것처럼 resourceVersion만 올린다(라벨 추가).
    custom_api.patch_namespaced_custom_object(
        CRD_GROUP,
        CRD_VERSION,
        namespace,
        WORKSPACE_PLURAL,
        "nb",
        {"metadata": {"labels": {"touched": "yes"}}},
    )

    assert (
        await repository.stop_idle(
            namespace=namespace,
            name="nb",
            resource_version=stale,
            idle_generation=created.generation + 1,
        )
        is False
    )
    unchanged = await repository.get(user_id, "nb")
    assert unchanged is not None
    assert unchanged.spec.desired_state is WorkspaceDesiredState.RUNNING
    assert unchanged.idle_stopped_generation is None

    assert (
        await repository.stop_idle(
            namespace=namespace,
            name="nb",
            resource_version=unchanged.resource_version,
            idle_generation=unchanged.generation + 1,
        )
        is True
    )
    stopped = await repository.get(user_id, "nb")
    assert stopped is not None
    assert stopped.generation == unchanged.generation + 1
    assert stopped.idle_stopped is True
    assert stopped.idle_stopped_generation == stopped.generation
    raw = custom_api.get_namespaced_custom_object(
        CRD_GROUP, CRD_VERSION, namespace, WORKSPACE_PLURAL, "nb"
    )
    assert raw["metadata"]["annotations"][IDLE_STOPPED_GENERATION_ANNOTATION] == str(
        stopped.generation
    )

    await repository.delete(user_id, "nb")
    await _wait_until_gone(repository, user_id, "nb")


# 같은 이름은 WorkspaceAlreadyExists. 동시에 만들어도 하나만 성공한다.
async def test_duplicate_name(
    repository: WorkspaceRepository, namespace: str, user_id: str
) -> None:
    results = await asyncio.gather(
        *(repository.create(owner_id=user_id, name="nb", spec=_SPEC) for _ in range(5)),
        return_exceptions=True,
    )
    assert sum(not isinstance(r, Exception) for r in results) == 1
    assert all(
        isinstance(r, WorkspaceAlreadyExists)
        for r in results
        if isinstance(r, Exception)
    )

    with pytest.raises(WorkspaceAlreadyExists):
        await repository.create(owner_id=user_id, name="nb", spec=_SPEC)


# 네임스페이스가 없으면 생성은 NamespaceNotFound, 목록은 빈 목록.
async def test_missing_namespace(repository: WorkspaceRepository) -> None:
    user_id = new_test_name()
    with pytest.raises(NamespaceNotFound):
        await repository.create(owner_id=user_id, name="nb", spec=_SPEC)
    assert await repository.list(user_id) == []


# 지워지는 중인 네임스페이스에 만들면 NamespaceTerminating(403 `being terminated`).
# finalizer로 네임스페이스를 종료 중에 붙잡아 둔다. operator 없이 API 서버만으로 재현된다.
async def test_terminating_namespace(
    repository: WorkspaceRepository, core_api: client.CoreV1Api
) -> None:
    user_id = new_test_name()
    name = f"user-{user_id}"
    core_api.create_namespace(
        {"metadata": {"name": name, "finalizers": [_HOLD_FINALIZER]}}
    )
    try:
        core_api.delete_namespace(name)
        with pytest.raises(NamespaceTerminating):
            await repository.create(owner_id=user_id, name="nb", spec=_SPEC)
    finally:
        core_api.patch_namespace(name, {"metadata": {"finalizers": None}})
        # 지워지는 중이 아니었다면(테스트가 앞에서 실패) 여기서 지운다.
        # 이미 사라졌거나(404) 종료 중이라 거절되면(409) 넘어간다.
        try:
            core_api.delete_namespace(name)
        except client.exceptions.ApiException as error:
            if error.status not in (404, 409):
                raise


# 없는 Workspace: 조회는 None, 변경·삭제는 WorkspaceNotFound.
async def test_not_found(
    repository: WorkspaceRepository, namespace: str, user_id: str
) -> None:
    assert await repository.get(user_id, "nope") is None
    with pytest.raises(WorkspaceNotFound):
        await repository.set_desired_state(
            owner_id=user_id, name="nope", desired_state=WorkspaceDesiredState.STOPPED
        )
    with pytest.raises(WorkspaceNotFound):
        await repository.delete(user_id, "nope")


# 정리 중(finalizer가 남은 채 삭제 시작): 조회는 deleting, 변경·재삭제는 성공, 같은 이름 생성은 거절.
async def test_deleting(
    repository: WorkspaceRepository,
    custom_api: client.CustomObjectsApi,
    namespace: str,
    user_id: str,
) -> None:
    await repository.create(owner_id=user_id, name="nb", spec=_SPEC)
    custom_api.patch_namespaced_custom_object(
        CRD_GROUP,
        CRD_VERSION,
        namespace,
        WORKSPACE_PLURAL,
        "nb",
        {"metadata": {"finalizers": [_HOLD_FINALIZER]}},
    )
    try:
        await repository.delete(user_id, "nb")

        found = await repository.get(user_id, "nb")
        assert found is not None and found.deleting is True
        await repository.set_desired_state(
            owner_id=user_id, name="nb", desired_state=WorkspaceDesiredState.STOPPED
        )
        await repository.delete(user_id, "nb")
        with pytest.raises(WorkspaceAlreadyExists):
            await repository.create(owner_id=user_id, name="nb", spec=_SPEC)
    finally:
        # 정리 실패가 원래 실패를 가리지 않게, 이미 없으면(404) 넘어간다.
        try:
            custom_api.patch_namespaced_custom_object(
                CRD_GROUP,
                CRD_VERSION,
                namespace,
                WORKSPACE_PLURAL,
                "nb",
                {"metadata": {"finalizers": None}},
            )
        except client.exceptions.ApiException as error:
            if error.status != 404:
                raise
    await _wait_until_gone(repository, user_id, "nb")


# Quota `count/workspaces.k8slab.io: 3`에 동시에 8개를 만들면 3개만 성공한다.
async def test_quota_limits_concurrent_creates(
    repository: WorkspaceRepository,
    core_api: client.CoreV1Api,
    namespace: str,
    user_id: str,
) -> None:
    limit, attempts = 3, 8
    core_api.create_namespaced_resource_quota(
        namespace,
        {
            "metadata": {"name": "workspaces"},
            "spec": {"hard": {"count/workspaces.k8slab.io": str(limit)}},
        },
    )
    # 막 만든 Quota는 사용량을 계산하기 전까지 생성을 모두 거절한다(WorkspaceQuotaNotReady).
    for _ in range(100):
        quota = core_api.read_namespaced_resource_quota("workspaces", namespace)
        if (
            quota.status
            and quota.status.used
            and "count/workspaces.k8slab.io" in quota.status.used
        ):
            break
        await asyncio.sleep(0.3)
    else:
        pytest.fail("Quota가 30초 안에 준비되지 않았다")

    results = await asyncio.gather(
        *(
            repository.create(owner_id=user_id, name=f"nb-{i}", spec=_SPEC)
            for i in range(attempts)
        ),
        return_exceptions=True,
    )

    failures = [r for r in results if isinstance(r, Exception)]
    assert len(results) - len(failures) == limit
    assert all(isinstance(f, WorkspaceQuotaExceeded) for f in failures), failures
    assert len(await repository.list(user_id)) == limit
