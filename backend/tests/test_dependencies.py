from types import SimpleNamespace
from typing import cast

from fastapi import Request
from pymongo.asynchronous.database import AsyncDatabase

from src.core.clock import SystemClock
from src.core.dependencies import get_db, get_job_repository, get_job_service
from src.repository.job_repository import JobRepository
from src.services.job_service import JobService


# app.state.db → 저장소 → 서비스(실제 시계) 순서로 조립된다. DB에는 붙지 않는다.
def test_dependency_chain() -> None:
    fake_db = cast(AsyncDatabase, {"jobs": object()})
    request = cast(
        Request, SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(db=fake_db)))
    )
    db = get_db(request)
    assert db is fake_db
    repository = get_job_repository(db)
    assert isinstance(repository, JobRepository)
    service = get_job_service(repository)
    assert isinstance(service, JobService)
    # 실제 시계를 조립하는지가 이 함수의 핵심이라 내부 필드를 직접 확인한다.
    assert isinstance(service._clock, SystemClock)
