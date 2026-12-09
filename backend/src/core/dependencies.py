"""실제 객체 조립. API는 FastAPI `Depends`로, lifespan은 `build_*`로 받는다(테스트는 가짜를 생성자로 주입)."""

from typing import Annotated

from fastapi import Depends, Request
from pymongo.asynchronous.database import AsyncDatabase

from src.core.clock import SystemClock
from src.repository.job_repository import JobRepository
from src.services.job_service import JobService


def build_job_repository(db: AsyncDatabase) -> JobRepository:
    """job 저장소를 만든다. lifespan(인덱스 생성)과 `get_job_repository`가 함께 쓴다."""
    return JobRepository(db)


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
