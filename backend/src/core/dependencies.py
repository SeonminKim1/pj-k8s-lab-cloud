"""실제 객체 조립. API는 FastAPI `Depends`로, lifespan은 `build_*`로 받는다(테스트는 가짜를 생성자로 주입)."""

import os
import time
from concurrent.futures import Executor, ThreadPoolExecutor
from typing import Annotated

import aiohttp
from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from kubernetes.client import (
    ApiClient,
    AppsV1Api,
    CoreV1Api,
    CustomObjectsApi,
    NetworkingV1Api,
    RbacAuthorizationV1Api,
)
from sqlalchemy.ext.asyncio import AsyncEngine

from src.core.auth_settings import AuthSettings, RateLimitSettings
from src.core.clock import SystemClock
from src.core.operator_settings import OperatorSettings
from src.models.usage_segment_models import UNIT_PRICES
from src.models.user_models import User
from src.models.workspace_models import DEFAULT_WORKSPACE_SIZE, SIZE_PRESETS
from src.repository.daily_usage_repository import DailyUsageRepository
from src.repository.tenant_repository import TenantRepository
from src.repository.usage_segment_repository import UsageSegmentRepository
from src.repository.user_repository import UserRepository
from src.repository.workspace_repository import WorkspaceRepository
from src.services.auth_service import AuthService
from src.services.daily_usage_service import DailyUsageService
from src.services.k8s_service import K8sQuotaService, K8sSecretService, K8sService
from src.services.notebook_service import NotebookService
from src.services.quota_service import QuotaService
from src.services.rate_limiter import SlidingWindowLimiter, client_ip_key
from src.services.signup_service import SignupService
from src.services.tenant_service import TenantService
from src.services.token_service import TokenService
from src.services.trial_service import TrialService
from src.services.usage_service import UsageService
from src.services.user_service import UserService
from src.services.workspace_idle_service import WorkspaceIdleService
from src.services.workspace_metering_service import WorkspaceMeteringService
from src.services.workspace_reconcile_service import WorkspaceReconcileService
from src.services.workspace_service import WorkspaceService
from src.services.workspace_size_service import WorkspaceSizeService

# 동시에 도는 비밀번호 해시·검증 수의 상한. argon2 한 번이 메모리 64MiB를 쓰므로 묶어 둔다.
PASSWORD_HASH_CONCURRENCY = int(os.getenv("PASSWORD_HASH_CONCURRENCY", "4"))


def build_user_repository(engine: AsyncEngine) -> UserRepository:
    """user 저장소(PostgreSQL)를 만든다."""
    return UserRepository(engine)


def build_usage_segment_repository(engine: AsyncEngine) -> UsageSegmentRepository:
    """사용 구간 저장소(PostgreSQL)를 만든다. operator만 쓴다."""
    return UsageSegmentRepository(engine)


def build_daily_usage_service(engine: AsyncEngine) -> DailyUsageService:
    """일 집계 서비스(PostgreSQL 집계 저장소)를 만든다. operator만 쓴다."""
    return DailyUsageService(DailyUsageRepository(engine))


def build_tenant_repository(
    api_client: ApiClient, request_timeout_s: float
) -> TenantRepository:
    """Tenant CR 저장소를 만든다. `CustomObjectsApi`는 클라이언트를 감싸기만 해 가볍다."""
    return TenantRepository(CustomObjectsApi(api_client), request_timeout_s)


def build_workspace_repository(
    api_client: ApiClient, request_timeout_s: float
) -> WorkspaceRepository:
    """Workspace CR 저장소를 만든다."""
    return WorkspaceRepository(CustomObjectsApi(api_client), request_timeout_s)


def build_k8s_secret_service(
    api_client: ApiClient, request_timeout_s: float
) -> K8sSecretService:
    """토큰 Secret 읽기 전용 래퍼. API(상세)와 operator(`K8sService` 안)가 쓴다."""
    return K8sSecretService(
        core=CoreV1Api(api_client), request_timeout_s=request_timeout_s
    )


def build_k8s_service(api_client: ApiClient, settings: OperatorSettings) -> K8sService:
    """operator의 하위 리소스 래퍼. tenant·workspace 반영 서비스가 함께 쓴다."""
    return K8sService(
        core=CoreV1Api(api_client),
        apps=AppsV1Api(api_client),
        networking=NetworkingV1Api(api_client),
        rbac=RbacAuthorizationV1Api(api_client),
        secrets=build_k8s_secret_service(api_client, settings.request_timeout_s),
        request_timeout_s=settings.request_timeout_s,
    )


def build_tenant_service(
    api_client: ApiClient, settings: OperatorSettings
) -> TenantService:
    """operator의 Tenant 반영 서비스를 만든다. operator startup이 한 번 부른다."""
    return TenantService(
        k8s=build_k8s_service(api_client, settings),
        tenants=build_tenant_repository(api_client, settings.request_timeout_s),
        settings=settings,
    )


def build_workspace_metering_service(
    *, engine: AsyncEngine, api_client: ApiClient, settings: OperatorSettings
) -> WorkspaceMeteringService:
    """operator의 사용 구간 기록 서비스를 만든다(반영 서비스와 고아 구간 훑기가 함께 쓴다)."""
    return WorkspaceMeteringService(
        segments=build_usage_segment_repository(engine),
        workspaces=build_workspace_repository(api_client, settings.request_timeout_s),
        clock=SystemClock(),
        settings=settings,
    )


def build_notebook_service(
    session: aiohttp.ClientSession, settings: OperatorSettings
) -> NotebookService:
    """노트북 클라이언트. 세션은 `build_notebook_session`으로 만든 것(operator startup이 만들고 닫는다)."""
    return NotebookService(session, endpoint=settings.notebook_endpoint)


def build_workspace_idle_service(
    *,
    api_client: ApiClient,
    settings: OperatorSettings,
    session: aiohttp.ClientSession,
) -> WorkspaceIdleService:
    """유휴 확인 서비스. 반영 서비스와 같은 클라이언트·타임아웃의 Workspace 저장소를 쓴다."""
    return WorkspaceIdleService(
        notebook=build_notebook_service(session, settings),
        workspaces=build_workspace_repository(api_client, settings.request_timeout_s),
        clock=SystemClock(),
        settings=settings,
    )


def build_workspace_reconcile_service(
    *,
    api_client: ApiClient,
    settings: OperatorSettings,
    metering: WorkspaceMeteringService,
    notebook_session: aiohttp.ClientSession,
) -> WorkspaceReconcileService:
    """operator의 Workspace 반영 서비스를 만든다. operator startup이 한 번 부른다."""
    return WorkspaceReconcileService(
        k8s=build_k8s_service(api_client, settings),
        workspaces=build_workspace_repository(api_client, settings.request_timeout_s),
        tenants=build_tenant_repository(api_client, settings.request_timeout_s),
        metering=metering,
        idle=build_workspace_idle_service(
            api_client=api_client, settings=settings, session=notebook_session
        ),
        clock=SystemClock(),
        settings=settings,
    )


def build_hash_executor() -> ThreadPoolExecutor:
    """비밀번호 해시 전용 스레드 풀. 스레드 수가 곧 동시 해시 수의 상한이다. lifespan이 만들고 닫는다."""
    return ThreadPoolExecutor(
        max_workers=PASSWORD_HASH_CONCURRENCY, thread_name_prefix="password-hash"
    )


def get_engine(request: Request) -> AsyncEngine:
    """lifespan이 `app.state`에 둔 PostgreSQL 엔진(유저가 쓴다)."""
    return request.app.state.engine


def get_hash_executor(request: Request) -> Executor:
    """lifespan이 `app.state`에 둔 해시 전용 스레드 풀."""
    return request.app.state.hash_executor


def get_user_repository(
    engine: Annotated[AsyncEngine, Depends(get_engine)],
) -> UserRepository:
    """요청마다 쓰는 user 저장소."""
    return build_user_repository(engine)


def get_user_service(
    repository: Annotated[UserRepository, Depends(get_user_repository)],
    hash_executor: Annotated[Executor, Depends(get_hash_executor)],
) -> UserService:
    """user 서비스(실제 시계, 앱 공용 해시 풀 조립)."""
    return UserService(
        repository=repository, clock=SystemClock(), hash_executor=hash_executor
    )


def get_daily_usage_repository(
    engine: Annotated[AsyncEngine, Depends(get_engine)],
) -> DailyUsageRepository:
    """요청마다 쓰는 `daily_usage` 저장소(사용량 조회는 읽기만 한다)."""
    return DailyUsageRepository(engine)


def get_usage_service(
    repository: Annotated[DailyUsageRepository, Depends(get_daily_usage_repository)],
) -> UsageService:
    """사용량 조회 서비스(실제 시계). 쿠버네티스에 의존하지 않는다."""
    return UsageService(repository=repository, clock=SystemClock())


def get_workspace_size_service() -> WorkspaceSizeService:
    """크기 프리셋 목록 서비스. 값과 기본 크기는 모두 상수에서 읽는다(생성 요청 모델도 같은 기본 크기 상수를 쓴다)."""
    return WorkspaceSizeService(
        presets=SIZE_PRESETS,
        prices=UNIT_PRICES,
        default_size=DEFAULT_WORKSPACE_SIZE,
    )


def get_k8s_api_client(request: Request) -> ApiClient:
    """lifespan이 `app.state`에 둔 쿠버네티스 클라이언트."""
    return request.app.state.k8s_api_client


def get_k8s_request_timeout(request: Request) -> float:
    """lifespan이 `app.state`에 둔 쿠버네티스 요청 타임아웃(초)."""
    return request.app.state.k8s_request_timeout_s


def get_tenant_repository(
    api_client: Annotated[ApiClient, Depends(get_k8s_api_client)],
    request_timeout_s: Annotated[float, Depends(get_k8s_request_timeout)],
) -> TenantRepository:
    """요청마다 쓰는 Tenant CR 저장소."""
    return build_tenant_repository(api_client, request_timeout_s)


def get_workspace_repository(
    api_client: Annotated[ApiClient, Depends(get_k8s_api_client)],
    request_timeout_s: Annotated[float, Depends(get_k8s_request_timeout)],
) -> WorkspaceRepository:
    """요청마다 쓰는 Workspace CR 저장소."""
    return build_workspace_repository(api_client, request_timeout_s)


def get_k8s_secret_service(
    api_client: Annotated[ApiClient, Depends(get_k8s_api_client)],
    request_timeout_s: Annotated[float, Depends(get_k8s_request_timeout)],
) -> K8sSecretService:
    """요청마다 쓰는 토큰 Secret 읽기 래퍼(상세 응답의 토큰)."""
    return build_k8s_secret_service(api_client, request_timeout_s)


def get_k8s_quota_service(
    api_client: Annotated[ApiClient, Depends(get_k8s_api_client)],
    request_timeout_s: Annotated[float, Depends(get_k8s_request_timeout)],
) -> K8sQuotaService:
    """요청마다 쓰는 ResourceQuota 읽기 래퍼(쿼터 조회). API만 쓰므로 operator용 `build_*`는 없다."""
    return K8sQuotaService(
        core=CoreV1Api(api_client), request_timeout_s=request_timeout_s
    )


def get_quota_service(
    tenants: Annotated[TenantRepository, Depends(get_tenant_repository)],
    quotas: Annotated[K8sQuotaService, Depends(get_k8s_quota_service)],
) -> QuotaService:
    """쿼터 조회 서비스. 현재 유저 의존성과 따로 쿠버네티스 클라이언트에 의존한다."""
    return QuotaService(tenants=tenants, quotas=quotas)


def get_workspace_service(
    workspaces: Annotated[WorkspaceRepository, Depends(get_workspace_repository)],
    tenants: Annotated[TenantRepository, Depends(get_tenant_repository)],
    secrets: Annotated[K8sSecretService, Depends(get_k8s_secret_service)],
) -> WorkspaceService:
    """workspace 서비스. 현재 유저 의존성과 따로 쿠버네티스 클라이언트에 의존한다."""
    return WorkspaceService(workspaces=workspaces, tenants=tenants, secrets=secrets)


def get_auth_settings(request: Request) -> AuthSettings:
    """lifespan이 `app.state`에 둔 JWT 설정."""
    return request.app.state.auth_settings


def get_token_service(
    settings: Annotated[AuthSettings, Depends(get_auth_settings)],
) -> TokenService:
    """토큰 서비스(실제 시계 조립)."""
    return TokenService(settings=settings, clock=SystemClock())


def get_auth_service(
    user_service: Annotated[UserService, Depends(get_user_service)],
    token_service: Annotated[TokenService, Depends(get_token_service)],
) -> AuthService:
    """auth 서비스."""
    return AuthService(user_service=user_service, token_service=token_service)


def get_ip_limiter(request: Request) -> SlidingWindowLimiter:
    """lifespan이 `app.state`에 둔 IP 묶음 제한기(가입·로그인·체험 로그인이 함께 센다)."""
    return request.app.state.ip_limiter


def get_email_limiter(request: Request) -> SlidingWindowLimiter:
    """lifespan이 `app.state`에 둔 이메일 묶음 제한기(로그인만 센다)."""
    return request.app.state.email_limiter


async def check_ip_rate_limit(
    request: Request,
    limiter: Annotated[SlidingWindowLimiter, Depends(get_ip_limiter)],
) -> None:
    """클라이언트 IP로 시도 하나를 센다. 넘으면 AUTH_RATE_LIMITED(429).

    `async def`여야 한다: 동기 의존성은 스레드 풀에서 돌아 제한기의 확인·기록이 겹칠 수 있다.
    주소는 uvicorn proxy headers가 정한 값이다(믿을 프록시는 `FORWARDED_ALLOW_IPS`).
    """
    host = request.client.host if request.client else None
    limiter.check(client_ip_key(host))


def get_login_service(
    user_service: Annotated[UserService, Depends(get_user_service)],
    token_service: Annotated[TokenService, Depends(get_token_service)],
    email_limiter: Annotated[SlidingWindowLimiter, Depends(get_email_limiter)],
) -> AuthService:
    """로그인 API의 auth 서비스. 이메일 제한기는 여기서만 넣는다(현재 유저 의존성은 세지 않는다)."""
    return AuthService(
        user_service=user_service,
        token_service=token_service,
        email_limiter=email_limiter,
    )


def get_trial_service(
    user_service: Annotated[UserService, Depends(get_user_service)],
    token_service: Annotated[TokenService, Depends(get_token_service)],
    tenant_repository: Annotated[TenantRepository, Depends(get_tenant_repository)],
) -> TrialService:
    """체험 계정 로그인 서비스. 가입처럼 쿠버네티스 클라이언트에 의존한다."""
    return TrialService(
        user_service=user_service,
        token_service=token_service,
        tenant_repository=tenant_repository,
    )


def build_rate_limiters(
    settings: RateLimitSettings,
) -> tuple[SlidingWindowLimiter, SlidingWindowLimiter]:
    """(IP 묶음, 이메일 묶음) 제한기. lifespan이 한 번 만들어 앱 전체가 나눠 쓴다."""
    ip = SlidingWindowLimiter(
        name="ip",
        limit=settings.ip_limit,
        window_s=settings.ip_window_s,
        monotonic=time.monotonic,
    )
    email = SlidingWindowLimiter(
        name="email",
        limit=settings.email_limit,
        window_s=settings.email_window_s,
        monotonic=time.monotonic,
    )
    return ip, email


def get_signup_service(
    user_service: Annotated[UserService, Depends(get_user_service)],
    tenant_repository: Annotated[TenantRepository, Depends(get_tenant_repository)],
) -> SignupService:
    """가입 서비스. 가입만 쿠버네티스 클라이언트에 의존한다."""
    return SignupService(user_service=user_service, tenant_repository=tenant_repository)


# auto_error=False: 헤더 없음·Bearer 아님·빈 토큰이면 None을 받고 서비스가 401로 바꾼다.
# 기본값(True)은 `{"detail"}` 본문으로 응답해 에러 형식이 달라진다. OpenAPI 보안 스킴 등록도 이것으로 된다.
bearer_scheme = HTTPBearer(
    auto_error=False,
    description="로그인 응답의 `access_token`. `Authorization: Bearer <토큰>`으로 보낸다",
)


async def get_current_user(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
    auth_service: Annotated[AuthService, Depends(get_auth_service)],
) -> User:
    """Bearer 토큰의 유저. 실패하면 AUTH_INVALID_TOKEN(401)."""
    token = credentials.credentials if credentials else None
    return await auth_service.current_user(token)


# 보호된 라우터가 받는 현재 유저. 라우터는 이 값을 읽지 않고 서비스에 그대로 넘긴다.
CurrentUser = Annotated[User, Depends(get_current_user)]


def build_notebook_session() -> aiohttp.ClientSession:
    """노트북 클라이언트 세션. 유저 서버가 통제하는 응답을 믿지 않는다.

    쿠키를 저장하지 않고(다른 유저 노트북에 실리지 않게), 프록시 환경 변수를 따르지 않고,
    압축을 풀지 않는다(압축 폭탄. 요청도 `Accept-Encoding: identity`로 보낸다).
    """
    return aiohttp.ClientSession(
        trust_env=False, cookie_jar=aiohttp.DummyCookieJar(), auto_decompress=False
    )
