"""여러 테스트가 함께 쓰는 가짜 객체."""

from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from enum import Enum

from src.core.auth_settings import AuthSettings
from src.models.k8s_names import namespace_for
from src.models.tenant_models import (
    MAX_WORKSPACES_PER_USER,
    Tenant,
    TenantPhase,
    TenantStatus,
)
from src.models.user_models import User
from src.models.workspace_models import (
    Workspace,
    WorkspaceDesiredState,
    WorkspacePhase,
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
    ) -> Workspace:
        """테스트가 CR을 직접 넣는다(operator가 쓴 status·정리 중 상태 포함)."""
        workspace = Workspace(
            name=name,
            namespace=namespace_for(owner_id),
            uid=f"uid-{owner_id}-{name}",
            generation=1,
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
                "spec": current.spec.model_copy(
                    update={"desired_state": desired_state}
                ),
            }
        )
        namespace.workspaces[name] = updated
        return updated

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
