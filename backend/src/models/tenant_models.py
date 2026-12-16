"""`Tenant` CR 모델. `Tenant`는 유저 하나의 계정 단위이고 이름이 유저 ID다(클러스터 스코프)."""

from enum import StrEnum
from typing import Any

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field

from src.models.workspace_models import CRD_API_VERSION

TENANT_KIND = "Tenant"
TENANT_PLURAL = "tenants"


class TenantPhase(StrEnum):
    """operator가 관찰해 쓰는 상태. 하위 리소스를 모두 만든 뒤에만 Ready다."""

    PENDING = "Pending"
    READY = "Ready"
    FAILED = "Failed"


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
    created_at: AwareDatetime = Field(description="생성 시각(UTC, 초 단위)")
    status: TenantStatus = Field(default_factory=TenantStatus)

    @classmethod
    def from_k8s(cls, obj: dict[str, Any]) -> "Tenant":
        """쿠버네티스 객체(dict)를 모델로 바꾼다."""
        metadata = obj["metadata"]
        return cls(
            name=metadata["name"],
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
