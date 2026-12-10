import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from src.core.db.mongodb import create_mongo_client, get_database
from src.core.dependencies import (
    build_hash_executor,
    build_job_repository,
    build_user_repository,
)
from src.core.exception.my_exception import MyApiError


# 시작: DB 연결, 해시 풀, 인덱스 생성. 종료: 풀·연결 정리. API 프로세스는 클러스터 설정을 읽지 않는다.
@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    # 풀을 먼저 만든다: 풀 설정이 잘못돼 실패하면 아직 아무것도 열리지 않았다.
    # 이후 클라이언트 생성·인덱스 생성 중 어디서 실패해도 바깥 finally가 풀을 닫는다.
    hash_executor = build_hash_executor()
    try:
        client = create_mongo_client()
        try:
            app.state.db = get_database(client)
            app.state.hash_executor = hash_executor
            await build_job_repository(app.state.db).ensure_indexes()
            await build_user_repository(app.state.db).ensure_indexes()
            yield
        finally:
            await client.close()
    finally:
        # 대기 중인 해시가 끝날 때까지 기다린다. 막히는 호출이라 이벤트 루프 밖에서 기다린다.
        await asyncio.to_thread(hash_executor.shutdown, wait=True)


app = FastAPI(lifespan=lifespan)


# MyApiError는 error_enum에 담긴 상태 코드로 구조화된 JSON 응답을 돌려준다.
@app.exception_handler(MyApiError)
async def my_api_error_handler(request: Request, exc: MyApiError) -> JSONResponse:
    return JSONResponse(
        status_code=exc.error_enum.status_code,
        content={"code": exc.error_enum.code, "message": exc.error_enum.message},
    )


# 그 외 모든 예외는 500 unknown_error로 통일한다.
@app.exception_handler(Exception)
async def unknown_error_handler(request: Request, exc: Exception) -> JSONResponse:
    return JSONResponse(
        status_code=500,
        content={"code": "unknown_error", "message": "알 수 없는 오류가 발생했습니다."},
    )
