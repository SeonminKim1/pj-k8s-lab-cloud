from datetime import UTC, datetime

from src.models.tenant_models import Tenant, TenantPhase, build_tenant_body


# 쿠버네티스 객체를 모델로 바꾼다. 모르는 필드는 무시한다.
def test_from_k8s() -> None:
    tenant = Tenant.from_k8s(
        {
            "metadata": {
                "name": "u0123456789ab",
                "creationTimestamp": "2026-12-17T01:02:03Z",
                "uid": "ignored",
            },
            "spec": {},
            "status": {"phase": "Ready", "namespace": "user-u0123456789ab"},
        }
    )
    assert tenant.name == "u0123456789ab"
    assert tenant.created_at == datetime(2026, 12, 17, 1, 2, 3, tzinfo=UTC)
    assert tenant.status.phase is TenantPhase.READY
    assert tenant.status.namespace == "user-u0123456789ab"
    assert tenant.status.reason is None


# operator가 아직 status를 쓰지 않았으면 phase가 None이다(Ready가 아니다).
def test_from_k8s_without_status() -> None:
    tenant = Tenant.from_k8s(
        {"metadata": {"name": "u1", "creationTimestamp": "2026-12-17T01:02:03Z"}}
    )
    assert tenant.status.phase is None


# 생성 요청 본문. spec은 빈 객체다(CRD가 spec을 요구한다).
def test_build_tenant_body() -> None:
    assert build_tenant_body("u1") == {
        "apiVersion": "k8slab.io/v1alpha1",
        "kind": "Tenant",
        "metadata": {"name": "u1"},
        "spec": {},
    }
