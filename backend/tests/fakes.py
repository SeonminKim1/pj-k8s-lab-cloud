"""여러 테스트가 함께 쓰는 가짜 객체."""

from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from enum import Enum
from typing import Any

from src.core.auth_settings import AuthSettings
from src.models.k8s_names import namespace_for
from src.models.tenant_models import (
    MAX_WORKSPACES_PER_USER,
    Tenant,
    TenantPhase,
    TenantStatus,
)
from src.models.usage_segment_models import UNIT_PRICES, UsageEndReason, UsageSegment
from src.models.user_models import User
from src.models.workspace_models import (
    Workspace,
    WorkspaceDesiredState,
    WorkspacePhase,
    WorkspaceSize,
    WorkspaceSpec,
    WorkspaceStatus,
)
from src.repository.user_repository import UserEmailConflictError, UserIdConflictError
from src.repository.workspace_repository import (
    NamespaceNotFound,
    NamespaceTerminating,
    WorkspaceAlreadyExists,
    WorkspaceNotFound,
    WorkspaceQuotaExceeded,
    WorkspaceQuotaNotReady,
)
from src.services.k8s_service import QuotaState
from src.services.token_service import TokenService

# 라우터 테스트가 쓰는 고정 JWT 키(32바이트 이상).
FAKE_JWT_SECRET_KEY = "router-test-secret-key-0123456789abcdef"


class FakeClock:
    """테스트가 정한 시각을 돌려주는 가짜 시계. `current`를 바꿔 시간을 옮긴다."""

    def __init__(self, now: datetime) -> None:
        self.current = now

    def now(self) -> datetime:
        return self.current


def make_token_service(clock: FakeClock) -> TokenService:
    """고정 키·만료 60분·주입한 시계로 만든 실제 토큰 서비스."""
    return TokenService(
        settings=AuthSettings(secret_key=FAKE_JWT_SECRET_KEY, expire_minutes=60),
        clock=clock,
    )


class FakeUserRepository:
    """메모리 저장소. ID·email 유니크를 흉내 낸다."""

    def __init__(self) -> None:
        self.users: list[User] = []
        # 다음 new_id()들이 돌려줄 ID. 비면 차례로 만든다.
        self.queued_ids: list[str] = []
        self._next_id = 0

    def new_id(self) -> str:
        if self.queued_ids:
            return self.queued_ids.pop(0)
        self._next_id += 1
        return f"u{self._next_id:012x}"

    async def insert(self, user: User) -> None:
        if any(u.id == user.id for u in self.users):
            raise UserIdConflictError
        if any(u.email == user.email for u in self.users):
            raise UserEmailConflictError
        self.users.append(user)

    async def find_by_email(self, email: str) -> User | None:
        return next((u for u in self.users if u.email == email), None)

    async def find_by_id(self, user_id: str) -> User | None:
        return next((u for u in self.users if u.id == user_id), None)


def make_tenant(
    user_id: str,
    *,
    phase: TenantPhase | None = TenantPhase.READY,
    deleting: bool = False,
) -> Tenant:
    """테스트용 Tenant. 기본은 Ready."""
    return Tenant(
        name=user_id,
        uid=f"tenant-uid-{user_id}",
        deleting=deleting,
        created_at=datetime(2026, 12, 1, tzinfo=UTC),
        status=TenantStatus(phase=phase, namespace=namespace_for(user_id)),
    )


class FakeTenantRepository:
    """메모리 Tenant 저장소. `ensure`를 부른 유저 ID를 기록한다.

    `error`를 정해 두면 `ensure`가 그 예외를 던진다(`get`은 `get_error`).
    `ensure`로 만든 Tenant는 status가 없다(operator가 아직 반영하지 않음).
    """

    def __init__(self, error: BaseException | None = None) -> None:
        self.ensured: list[str] = []
        self.error = error
        self.get_error: BaseException | None = None
        self.tenants: dict[str, Tenant] = {}

    async def ensure(self, user_id: str) -> Tenant:
        self.ensured.append(user_id)
        if self.error is not None:
            raise self.error
        return self.tenants.setdefault(user_id, make_tenant(user_id, phase=None))

    async def get(self, user_id: str) -> Tenant | None:
        if self.get_error is not None:
            raise self.get_error
        return self.tenants.get(user_id)


class NamespaceState(Enum):
    """가짜 유저 네임스페이스의 상태. 생성 거절 원인을 흉내 낸다."""

    READY = "ready"
    MISSING = "missing"
    TERMINATING = "terminating"
    QUOTA_NOT_READY = "quota_not_ready"


@dataclass
class _FakeNamespace:
    state: NamespaceState = NamespaceState.READY
    workspaces: dict[str, Workspace] = field(default_factory=dict)


class FakeWorkspaceRepository:
    """메모리 Workspace 저장소. 쿠버네티스가 지키는 규칙을 흉내 낸다.

    - 정리 중인 것을 포함해 `limit`개면 Quota 거절(이름 검사보다 먼저, 실제 admission 순서).
    - 같은 이름이면(정리 중 포함) 이미 있음.
    - 네임스페이스 상태(`namespace_state`)에 따라 없음·종료 중·Quota 미준비.
    - `delete`는 `hold_on_delete`면 정리 중으로 남기고, 아니면 바로 지운다.
    - `set_desired_state`는 값이 바뀔 때만 `generation`을 올린다(merge patch와 같다).
    생성 시각은 1초씩 늘린다(쿠버네티스처럼 초 단위).
    """

    def __init__(self, limit: int = MAX_WORKSPACES_PER_USER) -> None:
        self.limit = limit
        # 처음 보는 유저의 네임스페이스 상태. 라우터 테스트는 가입한 유저마다 READY로 둔다.
        self.default_namespace_state = NamespaceState.MISSING
        self.hold_on_delete = False
        self.namespaces: dict[str, _FakeNamespace] = {}
        self.calls: list[str] = []
        # `get`이 돌려줄 값을 한 번 바꾼다(조회 사이에 상태가 바뀐 경합을 흉내).
        self.next_get: list[Workspace | None] = []
        self.delete_error: BaseException | None = None
        # `set_desired_state`의 결과를 한 번 바꾼다(조회 뒤 삭제 시작·사라짐 경합을 흉내).
        # Workspace면 그것을 돌려주고, 예외면 던진다.
        self.next_set_result: list[Workspace | BaseException] = []
        self._clock = datetime(2026, 12, 17, 9, 0, 0, tzinfo=UTC)

    def namespace_state(self, owner_id: str, state: NamespaceState) -> None:
        self._namespace(owner_id).state = state

    def put(
        self,
        *,
        owner_id: str,
        name: str,
        spec: WorkspaceSpec,
        phase: WorkspacePhase | None = None,
        reason: str | None = None,
        deleting: bool = False,
        created_at: datetime | None = None,
        url: str | None = None,
        generation: int = 1,
        resource_version: str = "1",
        idle_stopped_generation: int | None = None,
    ) -> Workspace:
        """테스트가 CR을 직접 넣는다(operator가 쓴 status·정리 중 상태·유휴 중지 annotation 포함)."""
        workspace = Workspace(
            name=name,
            namespace=namespace_for(owner_id),
            uid=f"uid-{owner_id}-{name}",
            generation=generation,
            resource_version=resource_version,
            idle_stopped_generation=idle_stopped_generation,
            created_at=created_at or self._tick(),
            deleting=deleting,
            spec=spec,
            status=WorkspaceStatus(phase=phase, reason=reason, url=url),
        )
        self._namespace(owner_id).workspaces[name] = workspace
        return workspace

    async def create(
        self, *, owner_id: str, name: str, spec: WorkspaceSpec
    ) -> Workspace:
        self.calls.append("create")
        if owner_id not in self.namespaces:
            self.namespace_state(owner_id, self.default_namespace_state)
        namespace = self.namespaces.get(owner_id)
        state = namespace.state if namespace else NamespaceState.MISSING
        if state is NamespaceState.MISSING:
            raise NamespaceNotFound
        if state is NamespaceState.TERMINATING:
            raise NamespaceTerminating
        if state is NamespaceState.QUOTA_NOT_READY:
            raise WorkspaceQuotaNotReady
        assert namespace is not None
        if len(namespace.workspaces) >= self.limit:
            raise WorkspaceQuotaExceeded
        if name in namespace.workspaces:
            raise WorkspaceAlreadyExists
        return self.put(owner_id=owner_id, name=name, spec=spec)

    async def get(self, owner_id: str, name: str) -> Workspace | None:
        self.calls.append("get")
        if self.next_get:
            return self.next_get.pop(0)
        namespace = self.namespaces.get(owner_id)
        return namespace.workspaces.get(name) if namespace else None

    async def set_desired_state(
        self, *, owner_id: str, name: str, desired_state: WorkspaceDesiredState
    ) -> Workspace:
        self.calls.append("set_desired_state")
        if self.next_set_result:
            result = self.next_set_result.pop(0)
            if isinstance(result, BaseException):
                raise result
            return result
        namespace = self.namespaces.get(owner_id)
        if namespace is None or name not in namespace.workspaces:
            raise WorkspaceNotFound
        current = namespace.workspaces[name]
        if current.spec.desired_state is desired_state:
            return current
        updated = current.model_copy(
            update={
                "generation": current.generation + 1,
                "resource_version": _next_resource_version(current.resource_version),
                "spec": current.spec.model_copy(
                    update={"desired_state": desired_state}
                ),
            }
        )
        namespace.workspaces[name] = updated
        return updated

    async def stop_idle(
        self, *, namespace: str, name: str, resource_version: str, idle_generation: int
    ) -> bool:
        """실제 API 서버처럼 resourceVersion이 다르면 거절(False)하고, 같으면 쓰고 generation·rv를 올린다."""
        self.calls.append("stop_idle")
        if not resource_version:
            # 실제 저장소처럼 조건 없는 patch를 거절한다.
            raise ValueError("resourceVersion 없이 유휴 자동 중지를 쓰지 않는다")
        owner_id = namespace.removeprefix("user-")
        workspaces = self.namespaces.get(owner_id)
        current = None if workspaces is None else workspaces.workspaces.get(name)
        if current is None or current.resource_version != resource_version:
            return False
        workspaces.workspaces[name] = current.model_copy(
            update={
                "generation": current.generation + 1,
                "resource_version": _next_resource_version(current.resource_version),
                "idle_stopped_generation": idle_generation,
                "spec": current.spec.model_copy(
                    update={"desired_state": WorkspaceDesiredState.STOPPED}
                ),
            }
        )
        return True

    async def delete(self, owner_id: str, name: str) -> None:
        self.calls.append("delete")
        if self.delete_error is not None:
            raise self.delete_error
        namespace = self.namespaces.get(owner_id)
        if namespace is None or name not in namespace.workspaces:
            raise WorkspaceNotFound
        if self.hold_on_delete:
            current = namespace.workspaces[name]
            namespace.workspaces[name] = current.model_copy(update={"deleting": True})
        else:
            del namespace.workspaces[name]

    async def list(self, owner_id: str) -> list[Workspace]:
        self.calls.append("list")
        namespace = self.namespaces.get(owner_id)
        # 쿠버네티스는 정렬을 보장하지 않으므로 역순으로 돌려 서비스의 정렬을 확인한다.
        return list(reversed(namespace.workspaces.values())) if namespace else []

    def _namespace(self, owner_id: str) -> _FakeNamespace:
        return self.namespaces.setdefault(owner_id, _FakeNamespace())

    def _tick(self) -> datetime:
        self._clock += timedelta(seconds=1)
        return self._clock


class FakeSecretService:
    """메모리 토큰 Secret 읽기(`K8sSecretService` 대역). 소유·형식 판정은 실제 클래스의 테스트가 본다.

    `tokens`의 키는 (네임스페이스, 이름, 소유 CR uid)다. uid가 다르면 남의 Secret처럼 None이다.
    `error`를 넣으면 읽을 때 그 예외를 올린다(403·일시적 오류).
    """

    def __init__(self) -> None:
        self.tokens: dict[tuple[str, str, str], str] = {}
        self.error: Exception | None = None
        self.calls: list[tuple[str, str, str]] = []

    async def get_secret_token(
        self, *, namespace: str, name: str, owner_uid: str
    ) -> str | None:
        self.calls.append((namespace, name, owner_uid))
        if self.error is not None:
            raise self.error
        return self.tokens.get((namespace, name, owner_uid))


class FakeNotebookService:
    """메모리 노트북 클라이언트(`NotebookService` 대역). HTTP 규칙은 실제 클래스의 테스트가 본다.

    `responses`의 키는 경로(`/api/status`·`/api/kernels`)이고, 없으면 실패처럼 None이다.
    `calls`에 (네임스페이스, 이름, 호스트, 토큰, 경로)를 남긴다.
    """

    def __init__(self) -> None:
        self.responses: dict[str, Any] = {}
        self.calls: list[tuple[str, str, str, str, str]] = []

    async def get_json(
        self, *, workspace: Workspace, host: str, token: str, path: str
    ) -> Any | None:
        self.calls.append((workspace.namespace, workspace.name, host, token, path))
        return self.responses.get(path)


class FakeIdleService:
    """`WorkspaceIdleService` 대역. 부른 인자(workspace, host, token)를 기록하고, 정한 예외를 던진다."""

    def __init__(self) -> None:
        self.calls: list[tuple[Workspace, str, str]] = []
        self.error: BaseException | None = None

    async def check(self, workspace: Workspace, *, host: str, token: str) -> bool:
        self.calls.append((workspace, host, token))
        if self.error is not None:
            raise self.error
        return False


class FakeUsageSegmentRepository:
    """메모리 `usage_segments` 저장소. 실제 저장소의 규칙(열린 구간 하나, 열기 규칙, 멱등 닫기)을 흉내 낸다.

    - `open`: 이 uid에 `deleted`가 있으면 None, 열려 있으면 그것, 시작이 마지막 끝보다 이르면 max(관찰, 마지막 끝).
    - `close(ended_at=None)`: 마지막 확인으로 닫는다. 끝이 시작보다 이르면 시작.
    - `error`: 모든 호출이 이 예외를 던진다(DB 장애). `close_errors`: 그 uid의 닫기만 던진다.
    시각은 밀리초 맞춤을 하지 않는다(테스트가 정한 값 그대로).
    """

    def __init__(self) -> None:
        self.segments: list[UsageSegment] = []
        self.calls: list[tuple[str, dict[str, object]]] = []
        self.error: BaseException | None = None
        self.close_errors: dict[str, BaseException] = {}

    def put(
        self,
        *,
        workspace_uid: str,
        started_at: datetime,
        last_seen_at: datetime | None = None,
        owner_id: str = "u1",
        workspace_name: str = "nb",
        ended_at: datetime | None = None,
        end_reason: UsageEndReason | None = None,
    ) -> UsageSegment:
        """테스트가 구간을 직접 넣는다(닫힌 구간이면 ended_at·end_reason을 함께 준다)."""
        segment = UsageSegment(
            id=len(self.segments) + 1,
            workspace_uid=workspace_uid,
            owner_id=owner_id,
            workspace_name=workspace_name,
            size=WorkspaceSize.SMALL,
            unit_price=UNIT_PRICES[WorkspaceSize.SMALL],
            started_at=started_at,
            last_seen_at=last_seen_at or started_at,
            ended_at=ended_at,
            end_reason=end_reason,
            closed_at=ended_at,
        )
        self.segments.append(segment)
        return segment

    def names(self) -> list[str]:
        """불린 메서드 이름들(순서대로)."""
        return [name for name, _ in self.calls]

    async def open(
        self,
        *,
        workspace_uid: str,
        owner_id: str,
        workspace_name: str,
        size: WorkspaceSize,
        started_at: datetime,
        observed_at: datetime,
    ) -> UsageSegment | None:
        self._call(
            "open",
            workspace_uid=workspace_uid,
            started_at=started_at,
            observed_at=observed_at,
        )
        mine = [s for s in self.segments if s.workspace_uid == workspace_uid]
        if any(s.end_reason is UsageEndReason.DELETED for s in mine):
            return None
        existing = next((s for s in mine if s.is_open), None)
        if existing is not None:
            return existing
        ends = [s.ended_at for s in mine if s.ended_at is not None]
        start = started_at
        if ends and start < max(ends):
            start = max(observed_at, max(ends))
        segment = UsageSegment(
            id=len(self.segments) + 1,
            workspace_uid=workspace_uid,
            owner_id=owner_id,
            workspace_name=workspace_name,
            size=size,
            unit_price=UNIT_PRICES[size],
            started_at=start,
            last_seen_at=max(observed_at, start),
            ended_at=None,
            end_reason=None,
            closed_at=None,
        )
        self.segments.append(segment)
        return segment

    async def touch(self, *, workspace_uid: str, seen_at: datetime) -> bool:
        self._call("touch", workspace_uid=workspace_uid, seen_at=seen_at)
        index = self._open_index(workspace_uid)
        if index is None:
            return False
        current = self.segments[index]
        self.segments[index] = current.model_copy(
            update={"last_seen_at": max(current.last_seen_at, seen_at)}
        )
        return True

    async def close(
        self,
        *,
        workspace_uid: str,
        reason: UsageEndReason,
        ended_at: datetime | None,
    ) -> UsageSegment | None:
        self._call(
            "close", workspace_uid=workspace_uid, reason=reason, ended_at=ended_at
        )
        if workspace_uid in self.close_errors:
            raise self.close_errors[workspace_uid]
        index = self._open_index(workspace_uid)
        if index is None:
            return None
        current = self.segments[index]
        end = current.last_seen_at if ended_at is None else ended_at
        end = max(end, current.started_at)
        closed = current.model_copy(
            update={"ended_at": end, "end_reason": reason, "closed_at": end}
        )
        self.segments[index] = closed
        return closed

    async def get_open(self, workspace_uid: str) -> UsageSegment | None:
        self._call("get_open", workspace_uid=workspace_uid)
        index = self._open_index(workspace_uid)
        return None if index is None else self.segments[index]

    async def list_open(self) -> list[UsageSegment]:
        self._call("list_open")
        return [s for s in self.segments if s.is_open]

    def _call(self, name: str, **kwargs: object) -> None:
        self.calls.append((name, kwargs))
        # 실제 저장소처럼 시간대 없는 시각을 받지 않는다(부르는 쪽의 버그를 단위 테스트가 잡게).
        for value in kwargs.values():
            if isinstance(value, datetime) and value.tzinfo is None:
                raise ValueError("시간대가 없는 시각은 받지 않습니다.")
        if self.error is not None:
            raise self.error

    def _open_index(self, workspace_uid: str) -> int | None:
        return next(
            (
                i
                for i, s in enumerate(self.segments)
                if s.workspace_uid == workspace_uid and s.is_open
            ),
            None,
        )


class FakeQuotaService:
    """메모리 ResourceQuota 읽기(`K8sQuotaService` 대역). 404·status 옮기기는 실제 클래스의 테스트가 본다.

    `quotas`의 키는 (네임스페이스, 이름)이고 없으면 None(404)이다. `error`를 넣으면 읽을 때 그 예외를 올린다.
    """

    def __init__(self) -> None:
        self.quotas: dict[tuple[str, str], QuotaState] = {}
        self.error: Exception | None = None
        self.calls: list[tuple[str, str]] = []

    async def get_quota(self, *, namespace: str, name: str) -> QuotaState | None:
        self.calls.append((namespace, name))
        if self.error is not None:
            raise self.error
        return self.quotas.get((namespace, name))


def _next_resource_version(resource_version: str) -> str:
    """쓰기마다 오르는 resourceVersion(가짜). 숫자가 아니면 "1"부터."""
    return str(int(resource_version) + 1) if resource_version.isdigit() else "1"
