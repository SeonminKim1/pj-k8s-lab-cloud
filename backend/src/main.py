import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

from src.core.auth_settings import load_auth_settings, load_rate_limit_settings
from src.core.db.postgres import check_connection, create_db_engine
from src.core.dependencies import build_hash_executor, build_rate_limiters
from src.core.exception.my_exception import ErrorEnum, MyApiError, RateLimitedError
from src.core.exception.validation import error_for_validation
from src.core.k8s import build_k8s_api_client, load_k8s_request_timeout
from src.core.openapi import build_openapi
from src.routers import (
    auth_router,
    quota_router,
    usage_router,
    user_router,
    workspace_router,
    workspace_size_router,
)
from src.schemas.error_response import UNKNOWN_ERROR_BODY


# 시작: JWT·시도 제한 설정, 쿠버네티스 클라이언트, 해시 풀, PostgreSQL(연결 확인).
# 종료: 만든 반대 순서로 정리. 스키마는 만들지 않는다(마이그레이션은 `alembic upgrade head`로 따로 실행).
@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    # 설정을 가장 먼저 읽는다: 키가 없거나 약하면 아무것도 열기 전에 기동이 실패한다.
    app.state.auth_settings = load_auth_settings()
    # 시도 제한 값도 먼저 읽는다. 제한기는 프로세스 메모리라 재시작하면 처음부터 센다.
    app.state.ip_limiter, app.state.email_limiter = build_rate_limiters(
        load_rate_limit_settings()
    )
    # 쿠버네티스 설정도 아무것도 열기 전에 읽는다: kubeconfig가 없으면 배포 실수라 기동을 멈춘다.
    # 클러스터에 붙어 보지는 않는다. 클러스터가 잠시 내려가도 가입·로그인은 되어야 한다.
    app.state.k8s_request_timeout_s = load_k8s_request_timeout()
    k8s_api_client = build_k8s_api_client()
    try:
        app.state.k8s_api_client = k8s_api_client
        async with _open_stores(app):
            yield
    finally:
        k8s_api_client.close()


# 해시 풀, PostgreSQL을 열고 닫는다. 쿠버네티스 클라이언트와 들여쓰기를 나누려고 뗐다.
@asynccontextmanager
async def _open_stores(app: FastAPI) -> AsyncIterator[None]:
    # 풀을 먼저 만든다: 풀 설정이 잘못돼 실패하면 아직 아무것도 열리지 않았다.
    # 이후 어디서 실패해도 바깥 finally들이 그때까지 만든 것(엔진·풀)을 닫는다.
    hash_executor = build_hash_executor()
    try:
        app.state.hash_executor = hash_executor
        engine = create_db_engine()
        try:
            # DB에 닿지 않으면 여기서 기동이 실패한다(스키마 버전은 보지 않는다).
            await check_connection(engine)
            app.state.engine = engine
            yield
        finally:
            await engine.dispose()
    finally:
        # 대기 중인 해시가 끝날 때까지 기다린다. 막히는 호출이라 이벤트 루프 밖에서 기다린다.
        await asyncio.to_thread(hash_executor.shutdown, wait=True)


app = FastAPI(lifespan=lifespan)
app.include_router(auth_router.router, prefix="/api/v1")
app.include_router(user_router.router, prefix="/api/v1")
app.include_router(workspace_router.router, prefix="/api/v1")
app.include_router(usage_router.router, prefix="/api/v1")
app.include_router(quota_router.router, prefix="/api/v1")
app.include_router(workspace_size_router.router, prefix="/api/v1")
# 422를 400으로 바꿔 응답하므로 문서에서도 422를 지운다.
app.openapi = lambda: build_openapi(app)  # type: ignore[method-assign]


def _error_response(
    error: ErrorEnum, headers: dict[str, str] | None = None
) -> JSONResponse:
    """`ErrorEnum` 항목을 `{code, message}` 응답으로 만든다.

    토큰 401(`AUTH_INVALID_TOKEN`)에만 `WWW-Authenticate: Bearer`를 붙인다(RFC 6750).
    로그인 실패 401에는 붙이지 않는다. Bearer 토큰으로 다시 시도하라는 뜻이라 클라이언트가 토큰 만료로 오해한다.
    """
    if error is ErrorEnum.AUTH_INVALID_TOKEN:
        headers = {"WWW-Authenticate": "Bearer"}
    return JSONResponse(
        status_code=error.status_code,
        content={"code": error.code, "message": error.message},
        headers=headers,
    )


# MyApiError는 error_enum에 담긴 상태 코드로 구조화된 JSON 응답을 돌려준다.
@app.exception_handler(MyApiError)
async def my_api_error_handler(request: Request, exc: MyApiError) -> JSONResponse:
    if isinstance(exc, RateLimitedError):
        return _error_response(
            exc.error_enum, headers={"Retry-After": str(exc.retry_after_s)}
        )
    return _error_response(exc.error_enum)


# 요청 검증 에러(422)는 첫 에러의 필드에 맞는 코드 하나로 400 응답한다.
# 에러에는 입력값(비밀번호 원문일 수 있음)이 들어 있으므로 응답에 싣지 않고 로그도 남기지 않는다.
@app.exception_handler(RequestValidationError)
async def validation_error_handler(
    request: Request, exc: RequestValidationError
) -> JSONResponse:
    return _error_response(error_for_validation(exc.errors()))


# 그 외 모든 예외는 500 unknown_error로 통일한다.
@app.exception_handler(Exception)
async def unknown_error_handler(request: Request, exc: Exception) -> JSONResponse:
    return JSONResponse(status_code=500, content=UNKNOWN_ERROR_BODY)
