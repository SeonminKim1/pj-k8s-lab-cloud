"""`Tenant` CR 모델. `Tenant`는 유저 하나의 계정 단위이고 이름이 유저 ID다(클러스터 스코프)."""

from enum import StrEnum
from typing import Any

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field

from src.models.user_models import TRIAL_USER_ID
from src.models.workspace_models import CRD_API_VERSION

TENANT_KIND = "Tenant"
TENANT_PLURAL = "tenants"

# 유저당 workspace 개수 한도. Quota `count/workspaces.k8slab.io` 값이다(`CLAUDE.md` 고정 규칙, 환경 변수로 두지 않는다).
MAX_WORKSPACES_PER_USER = 10
# 체험 계정의 개수 한도. 방문자 모두가 workspace 하나를 나눠 쓴다.
MAX_WORKSPACES_TRIAL = 1


def max_workspaces_for(user_id: str) -> int:
    """유저의 workspace 개수 한도. 체험 계정만 1개다."""
    return MAX_WORKSPACES_TRIAL if user_id == TRIAL_USER_ID else MAX_WORKSPACES_PER_USER


class TenantPhase(StrEnum):
    """operator가 관찰해 쓰는 상태. 하위 리소스를 모두 만든 뒤에만 Ready다."""

    PENDING = "Pending"
    READY = "Ready"
    FAILED = "Failed"


class TenantReason(StrEnum):
    """`Failed`일 때 `status.reason`에 쓰는 고정 코드. 코드 목록의 유일한 정의다."""

    # 네임스페이스 `user-{유저 ID}`가 이미 있는데 이 Tenant의 것이 아니다.
    NAMESPACE_CONFLICT = "namespace_conflict"
    # 리소스 조회·apply가 4xx로 거절됐다(권한 설정 오류나 코드 버그).
    APPLY_REJECTED = "apply_rejected"


class TenantStatus(BaseModel):
    """`Tenant.status`: operator만 쓴다. 아직 쓰지 않았으면 모두 None이다."""

    model_config = ConfigDict(frozen=True, extra="ignore")

    phase: TenantPhase | None = Field(default=None, description="관찰된 상태")
    namespace: str | None = Field(default=None, description="유저 네임스페이스")
    reason: str | None = Field(default=None, description="Failed일 때의 고정 코드")


class Tenant(BaseModel):
    """`Tenant` CR 하나. 쿠버네티스 객체에서 `from_k8s`로 만든다."""

    model_config = ConfigDict(frozen=True)

    name: str = Field(description="CR 이름 = 유저 ID. CRD가 형식을 검증한다")
    uid: str = Field(
        description="쿠버네티스가 정한 객체 uid. 하위 리소스의 ownerReferences에 쓴다"
    )
    deleting: bool = Field(
        default=False, description="지워지는 중(`deletionTimestamp`가 있음)이면 True"
    )
    created_at: AwareDatetime = Field(description="생성 시각(UTC, 초 단위)")
    status: TenantStatus = Field(default_factory=TenantStatus)

    @classmethod
    def from_k8s(cls, obj: dict[str, Any]) -> "Tenant":
        """쿠버네티스 객체(dict)를 모델로 바꾼다."""
        metadata = obj["metadata"]
        return cls(
            name=metadata["name"],
            uid=metadata["uid"],
            deleting=metadata.get("deletionTimestamp") is not None,
            created_at=metadata["creationTimestamp"],
            status=TenantStatus.model_validate(obj.get("status") or {}),
        )


def build_tenant_body(user_id: str) -> dict[str, Any]:
    """`Tenant` 생성 요청 본문을 만든다. spec에는 필드가 없다."""
    return {
        "apiVersion": CRD_API_VERSION,
        "kind": TENANT_KIND,
        "metadata": {"name": user_id},
        "spec": {},
    }
