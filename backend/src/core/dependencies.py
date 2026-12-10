"""실제 객체 조립. API는 FastAPI `Depends`로, lifespan은 `build_*`로 받는다(테스트는 가짜를 생성자로 주입)."""

import os
from concurrent.futures import Executor, ThreadPoolExecutor
from typing import Annotated

from fastapi import Depends, Request
from pymongo.asynchronous.database import AsyncDatabase

from src.core.clock import SystemClock
from src.repository.job_repository import JobRepository
from src.repository.user_repository import UserRepository
from src.services.job_service import JobService
from src.services.user_service import UserService

# 동시에 도는 비밀번호 해시·검증 수의 상한. argon2 한 번이 메모리 64MiB를 쓰므로 묶어 둔다.
PASSWORD_HASH_CONCURRENCY = int(os.getenv("PASSWORD_HASH_CONCURRENCY", "4"))


def build_job_repository(db: AsyncDatabase) -> JobRepository:
    """job 저장소를 만든다. lifespan(인덱스 생성)과 `get_job_repository`가 함께 쓴다."""
    return JobRepository(db)


def build_user_repository(db: AsyncDatabase) -> UserRepository:
    """user 저장소를 만든다. lifespan(인덱스 생성)과 `get_user_repository`가 함께 쓴다."""
    return UserRepository(db)


def build_hash_executor() -> ThreadPoolExecutor:
    """비밀번호 해시 전용 스레드 풀. 스레드 수가 곧 동시 해시 수의 상한이다. lifespan이 만들고 닫는다."""
    return ThreadPoolExecutor(
        max_workers=PASSWORD_HASH_CONCURRENCY, thread_name_prefix="password-hash"
    )


def get_db(request: Request) -> AsyncDatabase:
    """lifespan이 `app.state`에 둔 DB."""
    return request.app.state.db


def get_job_repository(
    db: Annotated[AsyncDatabase, Depends(get_db)],
) -> JobRepository:
    """요청마다 쓰는 job 저장소."""
    return build_job_repository(db)


def get_job_service(
    repository: Annotated[JobRepository, Depends(get_job_repository)],
) -> JobService:
    """job 서비스(실제 시계 조립)."""
    return JobService(repository, SystemClock())


def get_hash_executor(request: Request) -> Executor:
    """lifespan이 `app.state`에 둔 해시 전용 스레드 풀."""
    return request.app.state.hash_executor


def get_user_repository(
    db: Annotated[AsyncDatabase, Depends(get_db)],
) -> UserRepository:
    """요청마다 쓰는 user 저장소."""
    return build_user_repository(db)


def get_user_service(
    repository: Annotated[UserRepository, Depends(get_user_repository)],
    hash_executor: Annotated[Executor, Depends(get_hash_executor)],
) -> UserService:
    """user 서비스(실제 시계, 앱 공용 해시 풀 조립)."""
    return UserService(
        repository=repository, clock=SystemClock(), hash_executor=hash_executor
    )
