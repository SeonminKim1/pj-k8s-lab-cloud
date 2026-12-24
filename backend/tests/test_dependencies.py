from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace
from typing import cast

import aiohttp
import pytest
from fastapi import Request
from kubernetes.client import ApiClient, CustomObjectsApi
from sqlalchemy.ext.asyncio import AsyncEngine

from src.core import dependencies
from src.core.auth_settings import AuthSettings
from src.core.clock import SystemClock
from src.core.dependencies import (
    build_daily_usage_service,
    build_hash_executor,
    build_notebook_session,
    build_tenant_service,
    build_usage_segment_repository,
    build_workspace_metering_service,
    build_workspace_reconcile_service,
    get_auth_service,
    get_auth_settings,
    get_daily_usage_repository,
    get_engine,
    get_hash_executor,
    get_k8s_api_client,
    get_k8s_quota_service,
    get_k8s_request_timeout,
    get_k8s_secret_service,
    get_quota_service,
    get_signup_service,
    get_tenant_repository,
    get_token_service,
    get_usage_service,
    get_user_repository,
    get_user_service,
    get_workspace_repository,
    get_workspace_service,
)
from src.core.operator_settings import OperatorSettings
from src.repository.daily_usage_repository import DailyUsageRepository
from src.repository.tenant_repository import TenantRepository
from src.repository.usage_segment_repository import UsageSegmentRepository
from src.repository.user_repository import UserRepository
from src.repository.workspace_repository import WorkspaceRepository
from src.services.auth_service import AuthService
from src.services.daily_usage_service import BATCH_SIZE, DailyUsageService
from src.services.k8s_service import K8sQuotaService, K8sSecretService, K8sService
from src.services.notebook_service import NotebookService
from src.services.quota_service import QuotaService
from src.services.signup_service import SignupService
from src.services.tenant_service import TenantService
from src.services.token_service import TokenService
from src.services.usage_service import UsageService
from src.services.user_service import UserService
from src.services.workspace_idle_service import WorkspaceIdleService
from src.services.workspace_metering_service import WorkspaceMeteringService
from src.services.workspace_reconcile_service import WorkspaceReconcileService
from src.services.workspace_service import WorkspaceService


# app.state의 PostgreSQL 엔진·해시 풀 → user 저장소 → 서비스(실제 시계, 앱 공용 풀) 순서로 조립된다.
def test_user_dependency_chain() -> None:
    fake_engine = cast(AsyncEngine, object())
    pool = ThreadPoolExecutor(max_workers=1)
    state = SimpleNamespace(engine=fake_engine, hash_executor=pool)
    request = cast(Request, SimpleNamespace(app=SimpleNamespace(state=state)))
    try:
        engine = get_engine(request)
        assert engine is fake_engine
        repository = get_user_repository(engine)
        assert isinstance(repository, UserRepository)
        # 저장소가 앱의 엔진을 받는지가 핵심이라 내부 필드를 직접 확인한다.
        assert repository._engine is fake_engine
        executor = get_hash_executor(request)
        assert executor is pool
        service = get_user_service(repository, executor)
        assert isinstance(service, UserService)
        # 실제 시계와 앱 공용 풀을 조립하는지가 핵심이라 내부 필드를 직접 확인한다.
        assert isinstance(service._clock, SystemClock)
        assert service._hash_executor is pool
    finally:
        pool.shutdown()


# 해시 풀의 스레드 수는 PASSWORD_HASH_CONCURRENCY다.
def test_build_hash_executor(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(dependencies, "PASSWORD_HASH_CONCURRENCY", 2)
    pool = build_hash_executor()
    try:
        assert pool._max_workers == 2
    finally:
        pool.shutdown()


# app.state의 JWT 설정 → 토큰 서비스(실제 시계) → auth 서비스 순서로 조립된다.
def test_auth_dependency_chain() -> None:
    settings = AuthSettings(secret_key="k" * 32, expire_minutes=60)
    request = cast(
        Request,
        SimpleNamespace(
            app=SimpleNamespace(state=SimpleNamespace(auth_settings=settings))
        ),
    )
    assert get_auth_settings(request) is settings
    token_service = get_token_service(settings)
    assert isinstance(token_service, TokenService)
    # 실제 시계와 앱 설정을 조립하는지가 핵심이라 내부 필드를 직접 확인한다.
    assert isinstance(token_service._clock, SystemClock)
    assert token_service._settings is settings
    user_service = cast(UserService, object())
    auth_service = get_auth_service(user_service, token_service)
    assert isinstance(auth_service, AuthService)


# app.state의 쿠버네티스 클라이언트·타임아웃 → Tenant 저장소 순서로 조립된다. 클러스터에는 붙지 않는다.
def test_tenant_dependency_chain() -> None:
    api_client = ApiClient()
    request = cast(
        Request,
        SimpleNamespace(
            app=SimpleNamespace(
                state=SimpleNamespace(
                    k8s_api_client=api_client, k8s_request_timeout_s=2.5
                )
            )
        ),
    )
    assert get_k8s_api_client(request) is api_client
    assert get_k8s_request_timeout(request) == 2.5
    repository = get_tenant_repository(api_client, 2.5)
    assert isinstance(repository, TenantRepository)
    # 앱의 클라이언트와 타임아웃을 그대로 쓰는지가 핵심이라 내부 필드를 직접 확인한다.
    assert isinstance(repository._api, CustomObjectsApi)
    assert repository._api.api_client is api_client
    assert repository._timeout == 2.5


# 앱의 쿠버네티스 클라이언트·타임아웃 → Workspace 저장소·토큰 Secret 읽기 → 서비스(Tenant 저장소와 함께) 순서로 조립된다.
def test_workspace_dependency_chain() -> None:
    api_client = ApiClient()
    repository = get_workspace_repository(api_client, 2.5)
    assert isinstance(repository, WorkspaceRepository)
    # 앱의 클라이언트와 타임아웃을 그대로 쓰는지가 핵심이라 내부 필드를 직접 확인한다.
    assert isinstance(repository._api, CustomObjectsApi)
    assert repository._api.api_client is api_client
    assert repository._timeout == 2.5
    tenants = get_tenant_repository(api_client, 2.5)
    secrets = get_k8s_secret_service(api_client, 2.5)
    assert isinstance(secrets, K8sSecretService)
    assert secrets._core.api_client is api_client
    assert secrets._timeout == 2.5
    service = get_workspace_service(repository, tenants, secrets)
    assert isinstance(service, WorkspaceService)
    assert service._workspaces is repository
    assert service._tenants is tenants
    assert service._secrets is secrets


# 앱의 쿠버네티스 클라이언트·타임아웃 → Quota 읽기 래퍼 → 서비스(Tenant 저장소와 함께) 순서로 조립된다.
def test_quota_dependency_chain() -> None:
    api_client = ApiClient()
    quotas = get_k8s_quota_service(api_client, 2.5)
    assert isinstance(quotas, K8sQuotaService)
    # 앱의 클라이언트와 타임아웃을 그대로 쓰는지가 핵심이라 내부 필드를 직접 확인한다.
    assert quotas._core.api_client is api_client
    assert quotas._timeout == 2.5
    tenants = get_tenant_repository(api_client, 2.5)
    service = get_quota_service(tenants, quotas)
    assert isinstance(service, QuotaService)
    assert service._tenants is tenants
    assert service._quotas is quotas


# 가입 서비스는 유저 서비스와 Tenant 저장소로 조립된다.
def test_signup_service_chain() -> None:
    user_service = cast(UserService, object())
    tenant_repository = cast(TenantRepository, object())
    service = get_signup_service(user_service, tenant_repository)
    assert isinstance(service, SignupService)
    assert service._tenant_repository is tenant_repository


# operator의 Tenant 반영 서비스: 같은 클라이언트로 typed API·저장소를 만들고 설정의 타임아웃을 쓴다.
def test_build_tenant_service() -> None:
    api_client = ApiClient()
    settings = OperatorSettings(
        quota_cpu="2",
        quota_memory="4Gi",
        quota_storage="100Gi",
        quota_pvc=10,
        ingress_namespace="kube-system",
        ingress_pod_label=("app.kubernetes.io/name", "traefik"),
        reconcile_interval_s=60.0,
        retry_s=2.0,
        request_timeout_s=2.5,
        unschedulable_timeout_s=300.0,
        workspace_host_domain="127.0.0.1.sslip.io",
        workspace_url_scheme="http",
        workspace_url_port=8080,
    )
    service = build_tenant_service(api_client, settings)
    assert isinstance(service, TenantService)
    assert service._settings is settings
    k8s = service._k8s
    assert isinstance(k8s, K8sService)
    assert k8s._timeout == 2.5
    assert k8s._core.api_client is api_client
    assert k8s._apps.api_client is api_client
    assert k8s._networking.api_client is api_client
    assert k8s._rbac.api_client is api_client
    assert isinstance(k8s._secrets, K8sSecretService)
    assert k8s._secrets._core.api_client is api_client
    assert k8s._secrets._timeout == 2.5
    assert service._tenants._api.api_client is api_client
    assert service._tenants._timeout == 2.5


# Workspace 반영 서비스: 같은 클라이언트·타임아웃으로 래퍼·두 저장소를 조립하고 실제 시계를 넣는다.
# 유휴 확인 서비스도 같은 클라이언트·타임아웃의 저장소, 주어진 세션·설정의 노트북 클라이언트를 쓴다.
async def test_build_workspace_reconcile_service() -> None:
    api_client = ApiClient()
    settings = OperatorSettings(
        quota_cpu="2",
        quota_memory="4Gi",
        quota_storage="100Gi",
        quota_pvc=10,
        ingress_namespace="kube-system",
        ingress_pod_label=("app.kubernetes.io/name", "traefik"),
        reconcile_interval_s=60.0,
        retry_s=2.0,
        request_timeout_s=2.5,
        unschedulable_timeout_s=300.0,
        workspace_host_domain="127.0.0.1.sslip.io",
        workspace_url_scheme="http",
        workspace_url_port=8080,
        idle_timeout_s=900.0,
        notebook_endpoint="http://127.0.0.1:8080",
    )
    metering = cast(WorkspaceMeteringService, object())
    session = build_notebook_session()
    try:
        service = build_workspace_reconcile_service(
            api_client=api_client,
            settings=settings,
            metering=metering,
            notebook_session=session,
        )
    finally:
        await session.close()
    assert isinstance(service, WorkspaceReconcileService)
    assert service._metering is metering
    assert service._settings is settings
    assert isinstance(service._clock, SystemClock)
    assert service._k8s._apps.api_client is api_client
    assert service._k8s._timeout == 2.5
    assert service._workspaces._api.api_client is api_client
    assert service._workspaces._timeout == 2.5
    assert service._tenants._api.api_client is api_client
    idle = service._idle
    assert isinstance(idle, WorkspaceIdleService)
    assert idle._settings is settings
    assert isinstance(idle._clock, SystemClock)
    assert idle._workspaces._api.api_client is api_client
    assert idle._workspaces._timeout == 2.5
    assert isinstance(idle._notebook, NotebookService)
    assert idle._notebook._session is session
    assert idle._notebook._endpoint == "http://127.0.0.1:8080"
    # 노트북 요청 하나의 시간은 SPEC 고정값 5초(쿠버네티스 타임아웃 설정과 상관없다).
    assert idle._notebook._timeout.total == 5.0


# 사용 구간 저장소는 주어진 엔진을 쓴다.
def test_build_usage_segment_repository() -> None:
    engine = cast(AsyncEngine, object())
    repository = build_usage_segment_repository(engine)
    assert isinstance(repository, UsageSegmentRepository)
    assert repository._engine is engine


# 사용량 조회: 앱 엔진의 `daily_usage` 저장소와 실제 시계. 쿠버네티스에 의존하지 않는다.
def test_usage_dependency_chain() -> None:
    engine = cast(AsyncEngine, object())
    repository = get_daily_usage_repository(engine)
    assert isinstance(repository, DailyUsageRepository)
    assert repository._engine is engine
    service = get_usage_service(repository)
    assert isinstance(service, UsageService)
    assert service._repository is repository
    assert isinstance(service._clock, SystemClock)


# 일 집계 서비스: 엔진의 집계 저장소, 기본 배치 크기.
def test_build_daily_usage_service() -> None:
    engine = cast(AsyncEngine, object())
    service = build_daily_usage_service(engine)
    assert isinstance(service, DailyUsageService)
    assert isinstance(service._repository, DailyUsageRepository)
    assert service._repository._engine is engine
    assert service._batch_size == BATCH_SIZE


# 사용 구간 기록 서비스: 엔진의 구간 저장소, 같은 클라이언트·타임아웃의 Workspace 저장소, 실제 시계, 설정.
def test_build_workspace_metering_service() -> None:
    api_client = ApiClient()
    engine = cast(AsyncEngine, object())
    settings = OperatorSettings(
        quota_cpu="2",
        quota_memory="4Gi",
        quota_storage="100Gi",
        quota_pvc=10,
        ingress_namespace="kube-system",
        ingress_pod_label=("app.kubernetes.io/name", "traefik"),
        reconcile_interval_s=60.0,
        retry_s=2.0,
        request_timeout_s=2.5,
        unschedulable_timeout_s=300.0,
        workspace_host_domain="127.0.0.1.sslip.io",
        workspace_url_scheme="http",
        workspace_url_port=8080,
    )
    service = build_workspace_metering_service(
        engine=engine, api_client=api_client, settings=settings
    )
    assert isinstance(service, WorkspaceMeteringService)
    assert service._segments._engine is engine
    assert service._workspaces._api.api_client is api_client
    assert service._workspaces._timeout == 2.5
    assert isinstance(service._clock, SystemClock)
    assert service._settings is settings


# 노트북 세션: 프록시 환경 변수를 따르지 않고(클러스터 안 주소가 프록시로 새지 않게) 쿠키를 저장하지 않고 압축을 풀지 않는다.
async def test_build_notebook_session() -> None:
    session = build_notebook_session()
    try:
        assert session.trust_env is False
        assert isinstance(session.cookie_jar, aiohttp.DummyCookieJar)
        assert session.auto_decompress is False
    finally:
        await session.close()
