from collections.abc import Callable, Iterator
from concurrent.futures import Executor, Future, ThreadPoolExecutor
from datetime import UTC, datetime
from typing import Any, cast

import pytest

from src.core.exception.my_exception import ErrorEnum, MyApiError
from src.models.k8s_names import is_user_id
from src.models.user_models import User
from src.repository.user_repository import (
    UserEmailConflictError,
    UserIdConflictError,
    UserRepository,
)
from src.services import user_service as user_service_module
from src.services.password_hashing import verify_password
from src.services.user_service import UserService

_NOW = datetime(2026, 12, 10, 1, 2, 3, 456000, tzinfo=UTC)


class FakeClock:
    """항상 같은 시각을 돌려주는 가짜 시계."""

    def now(self) -> datetime:
        return _NOW


class FakeUserRepository:
    """메모리 저장소. `_id`·email 유니크를 흉내 낸다."""

    def __init__(self) -> None:
        self.users: list[User] = []
        # 다음 new_id()들이 돌려줄 ID. 비면 차례로 만든다.
        self.queued_ids: list[str] = []
        self._next_id = 0

    def new_id(self) -> str:
        if self.queued_ids:
            return self.queued_ids.pop(0)
        self._next_id += 1
        return f"u{self._next_id:012x}"

    async def insert(self, user: User) -> None:
        if any(u.id == user.id for u in self.users):
            raise UserIdConflictError
        if any(u.email == user.email for u in self.users):
            raise UserEmailConflictError
        self.users.append(user)

    async def find_by_email(self, email: str) -> User | None:
        return next((u for u in self.users if u.email == email), None)

    async def find_by_id(self, user_id: str) -> User | None:
        return next((u for u in self.users if u.id == user_id), None)


class RecordingExecutor(Executor):
    """실제로 돌리면서 어떤 함수가 넘어왔는지 기록하는 풀. 해시가 주입된 풀에서만 도는지 확인한다."""

    def __init__(self) -> None:
        self._pool = ThreadPoolExecutor(max_workers=1)
        self.calls: list[str] = []

    def submit(self, fn: Callable[..., Any], /, *args: Any, **kwargs: Any) -> Future:
        self.calls.append(fn.__name__)
        return self._pool.submit(fn, *args, **kwargs)

    def shutdown(self, wait: bool = True, *, cancel_futures: bool = False) -> None:
        self._pool.shutdown(wait=wait, cancel_futures=cancel_futures)


@pytest.fixture
def repository() -> FakeUserRepository:
    return FakeUserRepository()


@pytest.fixture
def executor() -> Iterator[RecordingExecutor]:
    pool = RecordingExecutor()
    yield pool
    pool.shutdown()


@pytest.fixture
def service(repository: FakeUserRepository, executor: RecordingExecutor) -> UserService:
    return UserService(
        repository=cast(UserRepository, repository),
        clock=FakeClock(),
        hash_executor=executor,
    )


# 가입: ID 형식, 해시 저장(원문 아님), 가입 시각. 해시는 주입된 풀에서 돈다.
async def test_register(
    service: UserService, repository: FakeUserRepository, executor: RecordingExecutor
) -> None:
    user = await service.register(email="a@example.com", password="correct-horse")
    assert is_user_id(user.id)
    assert user.email == "a@example.com"
    assert user.password_hash != "correct-horse"
    assert verify_password(user.password_hash, "correct-horse")
    assert user.created_at == _NOW
    assert repository.users == [user]
    assert executor.calls == ["hash_password"]


# 이미 쓰인 이메일이면 USER_EMAIL_DUPLICATED(400).
async def test_register_email_duplicated(service: UserService) -> None:
    await service.register(email="a@example.com", password="correct-horse")
    with pytest.raises(MyApiError) as error:
        await service.register(email="a@example.com", password="other-horse")
    assert error.value.error_enum is ErrorEnum.USER_EMAIL_DUPLICATED


# 유저 ID가 한 번 충돌하면 새 ID로 다시 시도해 성공한다.
async def test_register_retries_id_conflict(
    service: UserService, repository: FakeUserRepository
) -> None:
    taken = await service.register(email="a@example.com", password="correct-horse")
    repository.queued_ids = [taken.id, "u00000000beef"]
    user = await service.register(email="b@example.com", password="correct-horse")
    assert user.id == "u00000000beef"


# ID와 이메일이 함께 겹치면 ID 충돌로 먼저 보고되지만, 새 ID로 다시 시도하면 이메일 중복이 드러난다.
async def test_register_id_and_email_conflict(
    service: UserService, repository: FakeUserRepository
) -> None:
    taken = await service.register(email="a@example.com", password="correct-horse")
    repository.queued_ids = [taken.id]
    with pytest.raises(MyApiError) as error:
        await service.register(email="a@example.com", password="other-horse")
    assert error.value.error_enum is ErrorEnum.USER_EMAIL_DUPLICATED


# ID가 3번 연달아 충돌하면 내부 에러(전역 핸들러가 500).
async def test_register_id_conflict_exhausted(
    service: UserService, repository: FakeUserRepository
) -> None:
    taken = await service.register(email="a@example.com", password="correct-horse")
    repository.queued_ids = [taken.id] * 3
    with pytest.raises(RuntimeError):
        await service.register(email="b@example.com", password="correct-horse")
    assert len(repository.users) == 1


# 로그인 정상. 검증은 주입된 풀에서 돈다.
async def test_authenticate(service: UserService, executor: RecordingExecutor) -> None:
    registered = await service.register(email="a@example.com", password="correct-horse")
    user = await service.authenticate(email="a@example.com", password="correct-horse")
    assert user == registered
    assert executor.calls == ["hash_password", "verify_password"]


# 대소문자·앞뒤 공백만 다른 이메일로도 같은 유저를 얻는다.
async def test_authenticate_normalizes_email(service: UserService) -> None:
    registered = await service.register(email="a@example.com", password="correct-horse")
    user = await service.authenticate(email=" A@Example.COM ", password="correct-horse")
    assert user == registered


# 틀린 비밀번호와 없는 이메일은 같은 USER_INVALID_CREDENTIALS(401).
# 없는 이메일이면 더미 검증을 돌려 응답 시간을 맞춘다.
async def test_authenticate_rejects_same_way(
    service: UserService,
    executor: RecordingExecutor,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await service.register(email="a@example.com", password="correct-horse")
    dummy_calls: list[str] = []

    def fake_verify_dummy(password: str) -> None:
        dummy_calls.append(password)

    monkeypatch.setattr(user_service_module, "verify_dummy", fake_verify_dummy)

    with pytest.raises(MyApiError) as wrong_password:
        await service.authenticate(email="a@example.com", password="wrong-horse")
    assert dummy_calls == []

    with pytest.raises(MyApiError) as no_email:
        await service.authenticate(email="b@example.com", password="wrong-horse")
    assert dummy_calls == ["wrong-horse"]

    assert wrong_password.value.error_enum is ErrorEnum.USER_INVALID_CREDENTIALS
    assert no_email.value.error_enum is ErrorEnum.USER_INVALID_CREDENTIALS
    # 더미 검증도 주입된 풀에서 돈다.
    assert executor.calls[-1] == "fake_verify_dummy"


# 저장된 해시가 깨졌으면 예외 대신 USER_INVALID_CREDENTIALS.
async def test_authenticate_broken_hash(
    service: UserService, repository: FakeUserRepository
) -> None:
    repository.users.append(
        User(
            id="u0123456789ab",
            email="a@example.com",
            password_hash="broken",
            created_at=_NOW,
        )
    )
    with pytest.raises(MyApiError) as error:
        await service.authenticate(email="a@example.com", password="correct-horse")
    assert error.value.error_enum is ErrorEnum.USER_INVALID_CREDENTIALS


# 유저 ID로 조회: 있으면 유저, 없으면 None.
async def test_find_user(service: UserService) -> None:
    registered = await service.register(email="a@example.com", password="correct-horse")
    assert await service.find_user(registered.id) == registered
    assert await service.find_user("u000000000000") is None
