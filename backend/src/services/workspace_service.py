"""workspace 생성·목록·상세·삭제·중지·시작 규칙. 원하는 상태는 `Workspace` CR에 두고 저장소로 다룬다.

개수 한도와 이름 중복은 쿠버네티스(Quota, 이름 유일성)가 원자적으로 지킨다. 이 서비스는
`Tenant` 준비 여부를 먼저 보고, 같은 이름을 미리 조회해 실패할 생성으로 Quota를 쓰지 않게 하며,
저장소 예외를 에러 코드로 바꾼다(spec "workspace 생성" 예외 변환표, "실패한 생성과 Quota").
"""

from src.core.exception.my_exception import ErrorEnum, MyApiError
from src.models.k8s_names import is_workspace_name, namespace_for
from src.models.tenant_models import TenantPhase
from src.models.user_models import User
from src.models.workspace_models import (
    Workspace,
    WorkspaceDesiredState,
    WorkspaceSpec,
)
from src.repository.tenant_repository import TenantRepository
from src.repository.workspace_repository import (
    NamespaceNotFound,
    NamespaceTerminating,
    WorkspaceAlreadyExists,
    WorkspaceNotFound,
    WorkspaceQuotaExceeded,
    WorkspaceQuotaNotReady,
    WorkspaceRepository,
)
from src.schemas.workspace_request import CreateWorkspaceRequest
from src.schemas.workspace_response import (
    WorkspaceDetailResponse,
    WorkspaceListResponse,
    WorkspaceResponse,
    WorkspaceStatusValue,
    response_status,
)
from src.services.k8s_service import K8sSecretService


class WorkspaceService:
    """workspace API의 비즈니스 로직. 시각은 쿠버네티스가 정하므로 시계를 받지 않는다."""

    def __init__(
        self,
        *,
        workspaces: WorkspaceRepository,
        tenants: TenantRepository,
        secrets: K8sSecretService,
    ) -> None:
        self._workspaces = workspaces
        self._tenants = tenants
        # 노트북 토큰 읽기 전용(상세만 쓴다). 쓰기 메서드가 없는 래퍼다.
        self._secrets = secrets

    async def create(
        self, *, owner: User, request: CreateWorkspaceRequest
    ) -> WorkspaceResponse:
        """`Tenant`가 `Ready`일 때만 CR을 만든다. 하위 리소스는 operator가 만든다.

        에러 우선순위는 준비 중 → 이름 → 한도다. 이름을 먼저 조회하는 이유: 이름이 겹쳐 거절된
        생성(409)도 Quota 사용량을 올리고, Quota 컨트롤러가 다시 셀 때(약 5분, 실측)까지 남는다.
        """
        await self._require_ready_tenant(owner.id)
        existing = await self._workspaces.get(owner.id, request.name)
        if existing is not None:
            raise MyApiError(
                ErrorEnum.WORKSPACE_NAME_DELETING
                if existing.deleting
                else ErrorEnum.WORKSPACE_NAME_DUPLICATED
            )
        # 생성 시 desiredState는 항상 Running이다(모델 기본값). 요청에는 이 필드가 없다.
        spec = WorkspaceSpec(type=request.type, size=request.size)
        try:
            workspace = await self._workspaces.create(
                owner_id=owner.id, name=request.name, spec=spec
            )
        except WorkspaceQuotaExceeded:
            raise MyApiError(ErrorEnum.WORKSPACE_LIMIT_EXCEEDED) from None
        except WorkspaceAlreadyExists:
            # 조회와 생성 사이에 같은 이름이 생긴 경합(동시 요청). 이때만 Quota가 잠깐 더 쓰인다.
            raise MyApiError(
                await self._name_conflict(owner.id, request.name)
            ) from None
        except (NamespaceNotFound, NamespaceTerminating, WorkspaceQuotaNotReady):
            # `Ready`가 낡았다(component-operator-tenant 넘김 규칙).
            raise MyApiError(ErrorEnum.TENANT_NOT_READY) from None
        return WorkspaceResponse.from_workspace(workspace)

    async def list_workspaces(
        self, *, owner: User, status: WorkspaceStatusValue | None
    ) -> WorkspaceListResponse:
        """정리 중인 것까지 자기 workspace 전체를 최신순으로. status가 있으면 그 상태만.

        네임스페이스가 없으면 저장소가 빈 목록을 준다(`Tenant`는 보지 않는다).
        """
        workspaces = await self._workspaces.list(owner.id)
        if status is not None:
            workspaces = [w for w in workspaces if response_status(w) == status]
        # 생성 시각이 초 단위라 같은 초가 흔하다. 같으면 이름 오름차순으로 순서를 고정한다.
        # 두 기준의 방향이 달라, 이름 순으로 먼저 정렬한 뒤 시각 내림차순으로 안정 정렬한다.
        workspaces = sorted(workspaces, key=lambda w: w.name)
        workspaces = sorted(workspaces, key=lambda w: w.created_at, reverse=True)
        return WorkspaceListResponse(
            items=[WorkspaceResponse.from_workspace(w) for w in workspaces]
        )

    async def get_workspace(self, *, owner: User, name: str) -> WorkspaceDetailResponse:
        """자기 workspace 하나와 노트북 토큰. 없음·정리 중·잘못된 이름은 모두 `WORKSPACE_NOT_FOUND`.

        토큰은 이 CR uid가 소유한 Secret에서만 읽는다(같은 이름을 다시 만든 경합에서 옛 토큰을 보이지 않게).
        쓸 수 있는 토큰이 없으면 None, 읽기 실패(403·일시적 오류)는 그대로 올라가 500이 된다(spec "에러 케이스").
        """
        workspace = await self._find_active(owner.id, name)
        token = await self._secrets.get_secret_token(
            namespace=namespace_for(owner.id),
            name=workspace.name,
            owner_uid=workspace.uid,
        )
        return WorkspaceDetailResponse.from_workspace_with_token(workspace, token=token)

    async def delete_workspace(self, *, owner: User, name: str) -> None:
        """CR을 지운다(Foreground). 없음·이미 정리 중·잘못된 이름은 모두 `WORKSPACE_NOT_FOUND`.

        저장소는 정리 중인 CR도 지우기에 성공하므로 먼저 조회로 막는다.
        """
        await self._find_active(owner.id, name)
        try:
            await self._workspaces.delete(owner.id, name)
        except WorkspaceNotFound:
            # 조회한 뒤에 사라졌다.
            raise MyApiError(ErrorEnum.WORKSPACE_NOT_FOUND) from None

    async def stop_workspace(self, *, owner: User, name: str) -> WorkspaceResponse:
        """중지: `desiredState=Stopped`. 반영(replicas 0)은 operator가 한다."""
        return await self._set_desired_state(
            owner=owner, name=name, desired_state=WorkspaceDesiredState.STOPPED
        )

    async def start_workspace(self, *, owner: User, name: str) -> WorkspaceResponse:
        """시작: `desiredState=Running`. 반영(replicas 1)은 operator가 한다."""
        return await self._set_desired_state(
            owner=owner, name=name, desired_state=WorkspaceDesiredState.RUNNING
        )

    async def _set_desired_state(
        self, *, owner: User, name: str, desired_state: WorkspaceDesiredState
    ) -> WorkspaceResponse:
        """중지·시작 공통(docs/012-api-workspace-lifecycle/spec.md "비즈니스 로직 단계").

        같은 값이어도 항상 쓴다. 조회한 값으로 건너뛰면, 조회와 쓰기 사이에 다른 요청(중지↔시작)이
        쓴 값을 덮지 못해 나중 요청이 사라진다. 같은 값의 merge patch는 generation을 올리지 않아
        멱등이다(component-operator-workspace 넘김 규칙).
        없음·정리 중·잘못된 이름, 조회 뒤 사라지거나 삭제가 시작된 것은 모두 `WORKSPACE_NOT_FOUND`.
        """
        await self._find_active(owner.id, name)
        try:
            updated = await self._workspaces.set_desired_state(
                owner_id=owner.id, name=name, desired_state=desired_state
            )
        except WorkspaceNotFound:
            # 조회한 뒤에 사라졌다.
            raise MyApiError(ErrorEnum.WORKSPACE_NOT_FOUND) from None
        if updated.deleting:
            # 조회한 뒤에 삭제가 시작됐다. operator는 정리만 하므로 쓴 값은 의미가 없다.
            raise MyApiError(ErrorEnum.WORKSPACE_NOT_FOUND)
        return WorkspaceResponse.from_workspace(updated)

    async def _require_ready_tenant(self, user_id: str) -> None:
        """`Tenant`가 `Ready`가 아니면 `TENANT_NOT_READY`. 없으면 다시 만들고 같은 에러다.

        가입 때 `Tenant` 생성이 실패했을 수 있다(api-auth). `ensure` 뒤에는 결과와 상관없이
        준비 중으로 응답한다(동시 요청이 먼저 만들어 이미 Ready여도 한 번 기다리게 한다).
        """
        tenant = await self._tenants.get(user_id)
        if tenant is None:
            await self._tenants.ensure(user_id)
            raise MyApiError(ErrorEnum.TENANT_NOT_READY)
        if tenant.deleting or tenant.status.phase is not TenantPhase.READY:
            raise MyApiError(ErrorEnum.TENANT_NOT_READY)

    async def _name_conflict(self, owner_id: str, name: str) -> ErrorEnum:
        """같은 이름이 있어 생성이 거절됐을 때, 정리 중인지 조회로 가린다(문구에 기대지 않는다).

        조회 사이에 사라졌으면 정리 중이었던 것이므로 같은 코드로 다시 시도를 안내한다.
        """
        existing = await self._workspaces.get(owner_id, name)
        if existing is None or existing.deleting:
            return ErrorEnum.WORKSPACE_NAME_DELETING
        return ErrorEnum.WORKSPACE_NAME_DUPLICATED

    async def _find_active(self, owner_id: str, name: str) -> Workspace:
        """정리 중이 아닌 자기 workspace. 이름 형식이 틀리면 쿠버네티스를 부르지 않는다."""
        if not is_workspace_name(name):
            raise MyApiError(ErrorEnum.WORKSPACE_NOT_FOUND)
        workspace = await self._workspaces.get(owner_id, name)
        if workspace is None or workspace.deleting:
            raise MyApiError(ErrorEnum.WORKSPACE_NOT_FOUND)
        return workspace
