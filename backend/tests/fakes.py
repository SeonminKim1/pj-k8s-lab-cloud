"""여러 테스트가 함께 쓰는 가짜 객체."""

from datetime import datetime

from src.core.auth_settings import AuthSettings
from src.models.user_models import User
from src.repository.user_repository import UserEmailConflictError, UserIdConflictError
from src.services.token_service import TokenService

# 라우터 테스트가 쓰는 고정 JWT 키(32바이트 이상).
FAKE_JWT_SECRET_KEY = "router-test-secret-key-0123456789abcdef"


class FakeClock:
    """테스트가 정한 시각을 돌려주는 가짜 시계. `current`를 바꿔 시간을 옮긴다."""

    def __init__(self, now: datetime) -> None:
        self.current = now

    def now(self) -> datetime:
        return self.current


def make_token_service(clock: FakeClock) -> TokenService:
    """고정 키·만료 60분·주입한 시계로 만든 실제 토큰 서비스."""
    return TokenService(
        settings=AuthSettings(secret_key=FAKE_JWT_SECRET_KEY, expire_minutes=60),
        clock=clock,
    )


class FakeUserRepository:
    """메모리 저장소. ID·email 유니크를 흉내 낸다."""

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


class FakeTenantRepository:
    """`ensure`를 부른 유저 ID를 기록한다. `error`를 정해 두면 그 예외를 던진다."""

    def __init__(self, error: BaseException | None = None) -> None:
        self.ensured: list[str] = []
        self.error = error

    async def ensure(self, user_id: str) -> object:
        self.ensured.append(user_id)
        if self.error is not None:
            raise self.error
        return object()
