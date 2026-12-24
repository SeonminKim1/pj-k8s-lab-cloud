"""`Workspace` CR 모델과 workspace 값 목록(타입·크기·상태·크기 프리셋).

값 목록은 여기가 유일한 정의다. `deploy/crds/workspaces.yaml`의 enum과 같아야 한다
(`tests/test_crd_schema.py`가 비교한다). 타입을 추가하면 `WorkspaceType`, CRD enum,
`services/workspace_templates.py`의 렌더러를 함께 늘린다.
"""

from enum import StrEnum
from typing import Any

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field

from src.models.k8s_names import NAMESPACE_PREFIX, validate_user_id

CRD_GROUP = "k8slab.io"
CRD_VERSION = "v1alpha1"
CRD_API_VERSION = f"{CRD_GROUP}/{CRD_VERSION}"
WORKSPACE_KIND = "Workspace"
WORKSPACE_PLURAL = "workspaces"
# 유휴 자동 중지가 `desiredState=Stopped`와 같은 patch에 남기는 annotation. 값은 그 patch로 오른 generation이다.
# 지금 generation과 같을 때만 지금의 Stopped가 유휴 자동 중지다(docs/034-component-idle-stop/spec.md).
IDLE_STOPPED_GENERATION_ANNOTATION = f"{CRD_GROUP}/idle-stopped-generation"


class WorkspaceType(StrEnum):
    """workspace 타입."""

    NOTEBOOK = "notebook"


class WorkspaceSize(StrEnum):
    """크기 프리셋 이름."""

    SMALL = "small"
    MEDIUM = "medium"
    LARGE = "large"


# 생성 요청에서 `size`를 생략하면 쓰는 크기. 요청 모델과 크기 목록 API가 함께 쓴다.
DEFAULT_WORKSPACE_SIZE = WorkspaceSize.SMALL


class WorkspaceDesiredState(StrEnum):
    """유저가 원하는 상태(쿠버네티스 표기). API 응답에서는 소문자로 바꿔 보여 준다."""

    RUNNING = "Running"
    STOPPED = "Stopped"


class WorkspacePhase(StrEnum):
    """operator가 관찰해 쓰는 상태(쿠버네티스 표기)."""

    PENDING = "Pending"
    RUNNING = "Running"
    STOPPED = "Stopped"
    FAILED = "Failed"


class WorkspaceReason(StrEnum):
    """`Failed`일 때 `status.reason`에 쓰는 고정 코드. 코드 목록의 유일한 정의다.

    CRD는 길이만 제한한다(`TenantReason`과 같은 방식). 기준: `docs/011-component-operator-workspace/spec.md`
    "실패 사유 코드".
    """

    # 유저당 한도(ResourceQuota)를 넘었다.
    QUOTA_EXCEEDED = "quota_exceeded"
    # 이미지를 받지 못했다.
    IMAGE_PULL_FAILED = "image_pull_failed"
    # 컨테이너가 반복해서 죽는다.
    CRASH_LOOP = "crash_loop"
    # 배치될 노드가 없는 채로 오래 지났다.
    UNSCHEDULABLE = "unschedulable"
    # 클러스터가 매니페스트·Pod를 거절했다(LimitRange·PSA 위반 포함).
    INVALID_MANIFEST = "invalid_manifest"
    # 네임스페이스의 소유 Tenant가 없다(유저 네임스페이스가 아닌 곳 포함).
    TENANT_NOT_FOUND = "tenant_not_found"


class SizePreset(BaseModel):
    """크기 프리셋 하나의 리소스 값. CPU·메모리는 requests와 limits에 같은 값으로 쓴다."""

    model_config = ConfigDict(frozen=True)

    cpu: str = Field(description="CPU 양(쿠버네티스 수량 표기, 예: 500m)")
    memory: str = Field(description="메모리 양(예: 1Gi)")
    storage: str = Field(description="PVC 저장 용량(예: 5Gi)")


SIZE_PRESETS: dict[WorkspaceSize, SizePreset] = {
    WorkspaceSize.SMALL: SizePreset(cpu="500m", memory="1Gi", storage="5Gi"),
    WorkspaceSize.MEDIUM: SizePreset(cpu="1", memory="2Gi", storage="10Gi"),
    WorkspaceSize.LARGE: SizePreset(cpu="2", memory="4Gi", storage="20Gi"),
}

# 쿠버네티스 표기(camelCase)와 파이썬 이름을 함께 받고, 쿠버네티스가 더하는 모르는 필드는 무시한다.
_K8S_MODEL_CONFIG = ConfigDict(
    frozen=True, validate_by_name=True, validate_by_alias=True, extra="ignore"
)


class WorkspaceSpec(BaseModel):
    """`Workspace.spec`: 유저가 정하는 원하는 상태."""

    model_config = _K8S_MODEL_CONFIG

    type: WorkspaceType = Field(description="workspace 타입. 만든 뒤 바꿀 수 없다")
    size: WorkspaceSize = Field(description="크기 프리셋. 만든 뒤 바꿀 수 없다")
    desired_state: WorkspaceDesiredState = Field(
        default=WorkspaceDesiredState.RUNNING,
        alias="desiredState",
        description="원하는 상태. 유저가 바꾸는 유일한 상태다",
    )

    def to_k8s(self) -> dict[str, Any]:
        """CR의 `spec`(쿠버네티스 표기)으로 바꾼다."""
        return self.model_dump(mode="json", by_alias=True)


# `status.url` 최대 길이(CRD `maxLength`와 같다). 실제 최대는 약 233자다(docs/013 spec).
WORKSPACE_URL_MAX_LENGTH = 300


class WorkspaceStatus(BaseModel):
    """`Workspace.status`: operator만 쓴다. operator가 아직 쓰지 않았으면 모두 None이다."""

    model_config = _K8S_MODEL_CONFIG

    phase: WorkspacePhase | None = Field(default=None, description="관찰된 상태")
    reason: str | None = Field(default=None, description="Failed일 때의 고정 코드")
    observed_generation: int | None = Field(
        default=None,
        alias="observedGeneration",
        description="operator가 반영한 metadata.generation",
    )
    url: str | None = Field(
        default=None,
        max_length=WORKSPACE_URL_MAX_LENGTH,
        description="접속 URL. operator가 설정과 CR uid로 계산한다. 소유 Tenant가 없으면 None",
    )


class Workspace(BaseModel):
    """`Workspace` CR 하나. 쿠버네티스 객체에서 `from_k8s`로 만든다."""

    model_config = ConfigDict(frozen=True)

    name: str = Field(description="CR 이름 = workspace 이름. CRD가 형식을 검증한다")
    namespace: str = Field(description="네임스페이스 `user-{유저 ID}`")
    uid: str = Field(
        description="CR uid. 과금 구간과 ownerReferences가 이 값으로 잇는다"
    )
    generation: int = Field(description="spec이 바뀌거나 삭제가 시작되면 오른다")
    created_at: AwareDatetime = Field(description="생성 시각(UTC, 초 단위)")
    deleting: bool = Field(description="정리 중(deletionTimestamp 있음)이면 True")
    deletion_timestamp: AwareDatetime | None = Field(
        default=None,
        description="삭제가 시작된 시각(`deletionTimestamp`, UTC, 초 단위). 삭제로 닫는 사용 구간의 끝 시각",
    )
    # 기본값: metadata 없이 모델을 만드는 테스트·가짜를 깨지 않는다. 빈 값으로는 조건부 patch를 하지 않는다.
    resource_version: str = Field(
        default="",
        description="`metadata.resourceVersion`. 유휴 자동 중지의 조건부 patch에 쓴다",
    )
    idle_stopped_generation: int | None = Field(
        default=None,
        description="유휴 자동 중지 annotation 값(그 patch로 오른 generation). 없거나 정수가 아니면 None",
    )
    spec: WorkspaceSpec
    status: WorkspaceStatus = Field(default_factory=WorkspaceStatus)

    @classmethod
    def from_k8s(cls, obj: dict[str, Any]) -> "Workspace":
        """쿠버네티스 객체(dict)를 모델로 바꾼다."""
        metadata = obj["metadata"]
        return cls(
            name=metadata["name"],
            namespace=metadata["namespace"],
            uid=metadata["uid"],
            generation=metadata["generation"],
            created_at=metadata["creationTimestamp"],
            deleting=metadata.get("deletionTimestamp") is not None,
            deletion_timestamp=metadata.get("deletionTimestamp"),
            resource_version=metadata.get("resourceVersion", ""),
            idle_stopped_generation=_annotation_int(
                metadata.get("annotations") or {}, IDLE_STOPPED_GENERATION_ANNOTATION
            ),
            spec=WorkspaceSpec.model_validate(obj["spec"]),
            # status가 없거나 null이면 빈 status다.
            status=WorkspaceStatus.model_validate(obj.get("status") or {}),
        )

    @property
    def idle_stopped(self) -> bool:
        """지금의 중지가 유휴 자동 중지인가. 유저가 다시 시작·중지하면 generation이 올라 False가 된다."""
        return (
            self.spec.desired_state is WorkspaceDesiredState.STOPPED
            and self.idle_stopped_generation == self.generation
        )

    @property
    def owner_id(self) -> str:
        """네임스페이스에서 `user-`를 뗀 소유자 유저 ID. 형식이 어긋나면 ValueError."""
        if not self.namespace.startswith(NAMESPACE_PREFIX):
            raise ValueError(f"유저 네임스페이스가 아닙니다: {self.namespace}")
        return validate_user_id(self.namespace.removeprefix(NAMESPACE_PREFIX))


def _annotation_int(annotations: dict[str, Any], key: str) -> int | None:
    """annotation 값을 0 이상 정수로 읽는다. ASCII 숫자가 아니면 None(손으로 고친 값을 믿지 않는다)."""
    value = annotations.get(key)
    if isinstance(value, str) and value.isascii() and value.isdigit():
        return int(value)
    return None


def build_workspace_body(
    *, name: str, namespace: str, spec: WorkspaceSpec
) -> dict[str, Any]:
    """`Workspace` 생성 요청 본문을 만든다."""
    return {
        "apiVersion": CRD_API_VERSION,
        "kind": WORKSPACE_KIND,
        "metadata": {"name": name, "namespace": namespace},
        "spec": spec.to_k8s(),
    }
