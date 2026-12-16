"""여러 테스트가 함께 쓰는 가짜 객체."""

from datetime import datetime

from src.core.auth_settings import AuthSettings
from src.models.job_models import Job, JobStatus
from src.models.user_models import User
from src.repository.job_repository import (
    JobNameConflictError,
    JobSlotConflictError,
    _to_object_id,
)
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


class FakeJobRepository:
    """메모리 저장소. 부분 유니크 인덱스(삭제 안 된 job의 슬롯·이름)를 흉내 낸다."""

    def __init__(self) -> None:
        self.jobs: list[Job] = []
        # 동시 요청이 먼저 가져간 것처럼 insert 때 충돌을 낼 슬롯.
        self.stolen_slots: set[int] = set()
        # 첫 자리를 a로 시작해 ID에 영문자가 들어가게 한다. 숫자뿐이면 대문자로 바꿔도 같아
        # 대문자 ID 테스트가 의미가 없다. 같은 길이라 문자열 비교가 만든 순서와 같다.
        self._next_id = 0xA << 92

    def new_id(self) -> str:
        self._next_id += 1
        return f"{self._next_id:024x}"

    def _active(self, owner_id: str) -> list[Job]:
        return [j for j in self.jobs if j.owner_id == owner_id and not j.is_deleted]

    async def find_used_slots(self, owner_id: str) -> set[int]:
        return {j.slot for j in self._active(owner_id)}

    async def find_active_by_owner(
        self, *, owner_id: str, status: JobStatus | None
    ) -> list[Job]:
        # 실제 저장소처럼 (created_at, id) 내림차순. 가짜 ID는 같은 길이의 16진수라
        # 문자열 비교가 만든 순서와 같다.
        jobs = [
            j for j in self._active(owner_id) if status is None or j.status == status
        ]
        return sorted(jobs, key=lambda j: (j.created_at, j.id), reverse=True)

    async def find_active_by_id(self, *, owner_id: str, job_id: str) -> Job | None:
        # 형식 검사는 실제 저장소의 함수를 그대로 쓰고, 실제 DB처럼 변환된 ObjectId 값으로 찾는다.
        # 그래서 검사가 느슨해지면(대문자 허용) 기본 테스트에서도 같은 job이 찾아져 드러난다.
        object_id = _to_object_id(job_id)
        if object_id is None:
            return None
        return next((j for j in self._active(owner_id) if j.id == str(object_id)), None)

    async def insert(self, job: Job) -> None:
        active = self._active(job.owner_id)
        if job.slot in self.stolen_slots or any(j.slot == job.slot for j in active):
            raise JobSlotConflictError
        if any(j.name == job.name for j in active):
            raise JobNameConflictError
        self.jobs.append(job)

    async def soft_delete(self, *, owner_id: str, job_id: str, now: datetime) -> bool:
        object_id = _to_object_id(job_id)
        if object_id is None:
            return False
        for job in self._active(owner_id):
            if job.id == str(object_id):
                job.is_deleted = True
                job.deleted_at = now
                job.updated_at = now
                return True
        return False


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
