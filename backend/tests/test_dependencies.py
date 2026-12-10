from concurrent.futures import ThreadPoolExecutor
from types import SimpleNamespace
from typing import cast

import pytest
from fastapi import Request
from pymongo.asynchronous.database import AsyncDatabase

from src.core import dependencies
from src.core.clock import SystemClock
from src.core.dependencies import (
    build_hash_executor,
    get_db,
    get_hash_executor,
    get_job_repository,
    get_job_service,
    get_user_repository,
    get_user_service,
)
from src.repository.job_repository import JobRepository
from src.repository.user_repository import UserRepository
from src.services.job_service import JobService
from src.services.user_service import UserService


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


# app.state의 DB·해시 풀 → user 저장소 → 서비스(실제 시계, 앱 공용 풀) 순서로 조립된다.
def test_user_dependency_chain() -> None:
    fake_db = cast(AsyncDatabase, {"users": object()})
    pool = ThreadPoolExecutor(max_workers=1)
    state = SimpleNamespace(db=fake_db, hash_executor=pool)
    request = cast(Request, SimpleNamespace(app=SimpleNamespace(state=state)))
    try:
        repository = get_user_repository(get_db(request))
        assert isinstance(repository, UserRepository)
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
