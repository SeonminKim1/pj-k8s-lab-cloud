"""user 가입·자격 증명 확인·조회 규칙."""

import asyncio
import secrets
from collections.abc import Callable
from concurrent.futures import Executor
from typing import TypeVar, TypeVarTuple

from src.core.clock import Clock
from src.core.exception.my_exception import ErrorEnum, MyApiError
from src.models.user_models import (
    TRIAL_EMAIL,
    TRIAL_USER_ID,
    Email,
    LoginEmail,
    LoginPassword,
    Password,
    User,
    normalize_email,
)
from src.repository.user_repository import (
    UserEmailConflictError,
    UserIdConflictError,
    UserRepository,
)

# 테스트가 `src.services.user_service.verify_dummy` 등을 바꿔 호출을 확인할 수 있게 이름으로 가져온다.
from src.services.password_hashing import hash_password, verify_dummy, verify_password

_T = TypeVar("_T")
_Ts = TypeVarTuple("_Ts")

# 새 유저 ID가 연달아 충돌할 때 다시 시도하는 최대 횟수. 48비트 랜덤이라 사실상 1번에 끝난다.
MAX_ID_ATTEMPTS = 3


class UserService:
    """user 도메인 로직. 저장은 저장소에, 시각은 시계에, 해시는 전용 스레드 풀에 맡긴다."""

    def __init__(
        self, *, repository: UserRepository, clock: Clock, hash_executor: Executor
    ) -> None:
        self._repository = repository
        self._clock = clock
        self._hash_executor = hash_executor

    async def _run_hash(self, function: Callable[[*_Ts], _T], *args: *_Ts) -> _T:
        """해시·검증을 전용 풀에서 돌린다. argon2는 수십 ms가 걸려 이벤트 루프를 막기 때문이다."""
        loop = asyncio.get_running_loop()
        return await loop.run_in_executor(self._hash_executor, function, *args)

    async def register(self, *, email: Email, password: Password) -> User:
        """유저를 만든다. 이미 쓰인 이메일이면 중복 에러.

        email·password는 입력 모델(`Email`·`Password`)로 검증·정규화를 마친 값이어야 한다.
        """
        password_hash = await self._run_hash(hash_password, password)
        now = self._clock.now()

        # 유저 ID 충돌은 새 ID로 다시 시도한다. 이메일 충돌은 바로 거절한다.
        for _ in range(MAX_ID_ATTEMPTS):
            user = User(
                id=self._repository.new_id(),
                email=email,
                password_hash=password_hash,
                created_at=now,
            )
            try:
                await self._repository.insert(user)
            except UserIdConflictError:
                continue
            except UserEmailConflictError:
                raise MyApiError(ErrorEnum.USER_EMAIL_DUPLICATED) from None
            return user

        # 전역 핸들러가 500으로 응답한다.
        raise RuntimeError(f"유저 ID가 {MAX_ID_ATTEMPTS}번 연달아 충돌했습니다.")

    async def ensure_trial_user(self) -> tuple[User, bool]:
        """체험 계정을 찾고, 없으면 만든다. (유저, 이 호출이 만들었는지)를 돌려준다.

        `register`는 ID 충돌 때 새 ID로 다시 시도하고 이메일 충돌을 400으로 바꾸므로 쓰지 않는다.
        동시에 처음 불러 충돌하면 다시 찾는다(먼저 넣은 쪽의 행). 그래도 없으면 예상 밖이라 올린다(500).
        """
        user = await self._repository.find_by_id(TRIAL_USER_ID)
        if user is not None:
            return user, False
        # 아무도 모르는 비밀번호의 해시. 이메일·비밀번호 로그인은 항상 실패한다.
        password_hash = await self._run_hash(hash_password, secrets.token_urlsafe(32))
        user = User(
            id=TRIAL_USER_ID,
            email=TRIAL_EMAIL,
            password_hash=password_hash,
            created_at=self._clock.now(),
        )
        try:
            await self._repository.insert(user)
        except (UserIdConflictError, UserEmailConflictError):
            existing = await self._repository.find_by_id(TRIAL_USER_ID)
            if existing is None:
                raise RuntimeError("체험 계정이 충돌 뒤에 없습니다.") from None
            return existing, False
        return user, True

    async def authenticate(self, *, email: LoginEmail, password: LoginPassword) -> User:
        """이메일·비밀번호가 맞으면 유저를 돌려준다.

        없는 이메일과 틀린 비밀번호는 같은 에러로 거절하고, 걸리는 시간도 비슷하게 맞춘다.
        """
        user = await self._repository.find_by_email(normalize_email(email))
        if user is None:
            # 비밀번호 확인과 같은 비용의 더미 검증으로 응답 시간을 맞춘다.
            await self._run_hash(verify_dummy, password)
            raise MyApiError(ErrorEnum.USER_INVALID_CREDENTIALS)
        if not await self._run_hash(verify_password, user.password_hash, password):
            raise MyApiError(ErrorEnum.USER_INVALID_CREDENTIALS)
        return user

    async def find_user(self, user_id: str) -> User | None:
        """유저 ID로 유저를 찾는다. 없으면 None(어떤 에러로 응답할지는 호출하는 쪽이 정한다)."""
        return await self._repository.find_by_id(user_id)
