"""실제 객체 조립. API는 FastAPI `Depends`로 이 함수들을 받는다(테스트는 가짜를 생성자로 주입)."""

from typing import Annotated

from fastapi import Depends, Request
from pymongo.asynchronous.database import AsyncDatabase

from src.core.clock import SystemClock
from src.repository.job_repository import JobRepository
from src.services.job_service import JobService


def get_db(request: Request) -> AsyncDatabase:
    """lifespan이 `app.state`에 둔 DB."""
    return request.app.state.db


def get_job_repository(
    db: Annotated[AsyncDatabase, Depends(get_db)],
) -> JobRepository:
    """job 저장소."""
    return JobRepository(db)


def get_job_service(
    repository: Annotated[JobRepository, Depends(get_job_repository)],
) -> JobService:
    """job 서비스(실제 시계 조립)."""
    return JobService(repository, SystemClock())
