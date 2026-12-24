"""유휴 자동 중지 한 번(`docs/034-component-idle-stop/spec.md` "처리 흐름" 3~7단계).

반영이 트리거 조건(Running·`Tenant` Ready·apply 거절 없음·notebook)을 확인한 뒤 부른다.
노트북에 활동을 묻고, 유휴면 CR을 다시 읽어 이번 반영의 spec 그대로인지 확인한 뒤 조건부 patch로 멈춘다.
"""

import logging
from typing import Any

from src.core.clock import Clock
from src.core.operator_settings import OperatorSettings
from src.models.workspace_models import Workspace, WorkspaceDesiredState
from src.repository.workspace_repository import WorkspaceRepository
from src.services.notebook_activity import IdleDecision, judge_kernels, judge_status
from src.services.notebook_service import NotebookService

logger = logging.getLogger(__name__)

STATUS_PATH = "/api/status"
KERNELS_PATH = "/api/kernels"


class WorkspaceIdleService:
    """workspace 하나가 유휴인지 묻고, 유휴면 `spec.desiredState`를 `Stopped`로 바꾼다.

    노트북 실패는 멈추지 않는 것으로 끝낸다(경고는 `NotebookService`가 남긴다). 쿠버네티스 예외는 올린다.
    """

    def __init__(
        self,
        *,
        notebook: NotebookService,
        workspaces: WorkspaceRepository,
        clock: Clock,
        settings: OperatorSettings,
    ) -> None:
        self._notebook = notebook
        self._workspaces = workspaces
        self._clock = clock
        self._settings = settings

    async def check(self, workspace: Workspace, *, host: str, token: str) -> bool:
        """유휴면 멈추고 True. 활동 중·판정 불가·판정 뒤 CR이 바뀜·patch 거절이면 False.

        workspace는 이번 반영이 읽은 CR이고, token은 그 반영이 apply에 쓴 노트북 토큰이다.
        """
        status = await self._get(workspace, host=host, token=token, path=STATUS_PATH)
        judgement = judge_status(
            status, now=self._clock.now(), idle_timeout_s=self._settings.idle_timeout_s
        )
        decision = judgement.decision
        if decision is IdleDecision.UNKNOWN:
            self._warn_malformed(workspace, path=STATUS_PATH, body=status)
            return False
        if decision is IdleDecision.NEEDS_KERNELS:
            # 유휴 후보일 때만 커널을 묻는다(요청을 줄인다). busy 커널은 활동이다.
            kernels = await self._get(
                workspace, host=host, token=token, path=KERNELS_PATH
            )
            decision = judge_kernels(kernels)
            if decision is IdleDecision.UNKNOWN:
                self._warn_malformed(workspace, path=KERNELS_PATH, body=kernels)
                return False
        if decision is not IdleDecision.IDLE:
            return False
        if not await self._stop(workspace):
            return False
        logger.info(
            "유휴 자동 중지 %s/%s (마지막 활동 %s)",
            workspace.namespace,
            workspace.name,
            judgement.last_activity.isoformat() if judgement.last_activity else None,
        )
        return True

    async def _get(
        self, workspace: Workspace, *, host: str, token: str, path: str
    ) -> Any | None:
        """노트북 JSON 하나(실패는 None)."""
        return await self._notebook.get_json(
            workspace=workspace, host=host, token=token, path=path
        )

    async def _stop(self, workspace: Workspace) -> bool:
        """CR을 다시 읽어 이번 반영의 spec 그대로일 때만 조건부 patch한다(SPEC 5·6단계)."""
        current = await self._workspaces.get(workspace.owner_id, workspace.name)
        # 판정 뒤 유저가 지웠거나(같은 이름 재생성 포함), 시작·중지로 spec을 바꿨으면 쓰지 않는다.
        if (
            current is None
            or current.uid != workspace.uid
            or current.deleting
            or current.generation != workspace.generation
            or current.spec.desired_state is not WorkspaceDesiredState.RUNNING
        ):
            return False
        # 다시 읽은 resourceVersion이 조건이다. 그 사이 바뀌면 API 서버가 409로 거절한다(False).
        # annotation은 이 patch로 spec이 바뀌어 오를 generation이다(`Workspace.idle_stopped`).
        return await self._workspaces.stop_idle(
            namespace=current.namespace,
            name=current.name,
            resource_version=current.resource_version,
            idle_generation=current.generation + 1,
        )

    @staticmethod
    def _warn_malformed(workspace: Workspace, *, path: str, body: Any) -> None:
        """응답은 받았지만 형식이 틀림. 받지 못한 것(None)은 `NotebookService`가 이미 경고했다. 본문은 싣지 않는다."""
        if body is None:
            return
        logger.warning(
            "노트북 응답 형식이 틀려 유휴를 판정하지 않음 %s/%s %s",
            workspace.namespace,
            workspace.name,
            path,
        )
