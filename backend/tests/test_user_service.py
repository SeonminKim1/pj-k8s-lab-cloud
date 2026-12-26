from collections.abc import Callable, Iterator
from concurrent.futures import Executor, Future, ThreadPoolExecutor
from datetime import UTC, datetime
from typing import Any, cast

import pytest

from src.core.exception.my_exception import ErrorEnum, MyApiError
from src.models.k8s_names import is_user_id
from src.models.user_models import User
from src.repository.user_repository import UserIdConflictError, UserRepository
from src.services import user_service as user_service_module
from src.services.password_hashing import verify_password
from src.services.user_service import UserService
from tests.fakes import FakeClock, FakeUserRepository

_NOW = datetime(2026, 12, 10, 1, 2, 3, 456000, tzinfo=UTC)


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
        clock=FakeClock(_NOW),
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


# 체험 계정이 없으면 고정 ID·이메일로 만들고(True), 비밀번호 해시는 주입된 풀에서 만든다.
async def test_ensure_trial_user_creates(
    service: UserService, repository: FakeUserRepository, executor: RecordingExecutor
) -> None:
    user, created = await service.ensure_trial_user()
    assert created is True
    assert (user.id, user.email, user.created_at) == (
        "trial",
        "trial@k8slab.invalid",
        _NOW,
    )
    assert repository.users == [user]
    assert executor.calls == ["hash_password"]


# 있으면 만들지 않고 그대로 돌려준다(False). 해시도 하지 않는다.
async def test_ensure_trial_user_existing(
    service: UserService, repository: FakeUserRepository, executor: RecordingExecutor
) -> None:
    first, _ = await service.ensure_trial_user()
    executor.calls.clear()
    second, created = await service.ensure_trial_user()
    assert (second, created) == (first, False)
    assert executor.calls == []
    assert len(repository.users) == 1


# 이메일·비밀번호 로그인으로는 체험 계정에 들어갈 수 없다(아무도 모르는 비밀번호).
async def test_trial_user_cannot_login_with_password(service: UserService) -> None:
    await service.ensure_trial_user()
    for password in ("", "trial", "password"):
        with pytest.raises(MyApiError) as exc_info:
            await service.authenticate(email="trial@k8slab.invalid", password=password)
        assert exc_info.value.error_enum is ErrorEnum.USER_INVALID_CREDENTIALS


# 찾은 뒤 넣기 전에 다른 요청이 먼저 넣었으면(충돌) 그 행을 돌려준다(False).
async def test_ensure_trial_user_conflict_returns_existing(
    service: UserService, repository: FakeUserRepository
) -> None:
    other = User(
        id="trial",
        email="trial@k8slab.invalid",
        password_hash="other-hash",
        created_at=_NOW,
    )
    original_find = repository.find_by_id
    calls = 0

    async def find_then_race(user_id: str) -> User | None:
        nonlocal calls
        calls += 1
        if calls == 1:
            # 첫 조회는 없음, 그 사이 다른 요청이 넣는다.
            repository.users.append(other)
            return None
        return await original_find(user_id)

    repository.find_by_id = find_then_race  # type: ignore[method-assign]
    user, created = await service.ensure_trial_user()
    assert (user, created) == (other, False)
    assert repository.users == [other]


# 충돌했는데 다시 찾아도 없으면 예상 밖이라 올린다(전역 처리기가 500).
async def test_ensure_trial_user_conflict_then_missing(
    service: UserService, repository: FakeUserRepository
) -> None:
    async def always_missing(user_id: str) -> User | None:
        return None

    async def conflict(user: User) -> None:
        raise UserIdConflictError

    repository.find_by_id = always_missing  # type: ignore[method-assign]
    repository.insert = conflict  # type: ignore[method-assign]
    with pytest.raises(RuntimeError):
        await service.ensure_trial_user()
