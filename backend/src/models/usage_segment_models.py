"""usage_segment 도메인 모델: 사용 구간(`usage_segments` 행), 끝 사유, 크기별 단가.

값 목록(`UsageEndReason`, `UNIT_PRICES`의 키)은 여기가 유일한 정의다. `usage_segments`의 CHECK 제약
(`db_tables.py`, 마이그레이션 `0002`)과 같아야 한다(`tests/integration/test_migrations.py`가 비교한다).
크기를 추가하면 `UNIT_PRICES`와 마이그레이션의 크기 CHECK를 함께 늘린다.
"""

from enum import StrEnum

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field

from src.models.workspace_models import WorkspaceSize


class UsageEndReason(StrEnum):
    """구간이 닫힌 이유(`CLAUDE.md` "과금")."""

    STOPPED = "stopped"  # 유저가 중지함
    IDLE = "idle"  # 유휴 자동 중지
    DELETED = "deleted"  # workspace 삭제
    FAILED = "failed"  # workspace가 Failed가 됨
    # Ready를 잃었지만 Failed는 아님(Pod 재시작, 노드 문제), 또는 끝을 몰라 마지막 확인 시각으로 닫음.
    INTERRUPTED = "interrupted"


# 크기 프리셋별 단가(정수 원/시간). 구간을 열 때 스냅샷하므로 바꿔도 지난 구간의 금액은 그대로다.
# CPU 요청량에 비례하게 잡았다(small 0.5코어, medium 1코어, large 2코어).
UNIT_PRICES: dict[WorkspaceSize, int] = {
    WorkspaceSize.SMALL: 100,
    WorkspaceSize.MEDIUM: 200,
    WorkspaceSize.LARGE: 400,
}


class UsageSegment(BaseModel):
    """사용 구간 하나(`usage_segments` 행). 저장소만 만든다. 시각은 UTC·밀리초."""

    model_config = ConfigDict(frozen=True)

    id: int = Field(description="구간 ID. DB가 정한다")
    workspace_uid: str = Field(
        description="Workspace CR uid. 구간과 workspace를 잇는 키(이름은 다시 쓸 수 있다)"
    )
    owner_id: str = Field(description="유저 ID. 집계 단위")
    workspace_name: str = Field(description="열 때의 workspace 이름. 기록용")
    size: WorkspaceSize = Field(description="열 때의 크기 프리셋")
    unit_price: int = Field(description="열 때의 단가(원/시간). `UNIT_PRICES` 스냅샷")
    started_at: AwareDatetime = Field(
        description="시작 시각. 이전 구간의 끝 시각보다 이르지 않다(겹침 방지)"
    )
    last_seen_at: AwareDatetime = Field(
        description="마지막으로 Ready를 본 시각. 끝을 모를 때 끝 시각이 된다. 뒤로 가지 않는다"
    )
    ended_at: AwareDatetime | None = Field(description="끝 시각. 열린 구간이면 None")
    end_reason: UsageEndReason | None = Field(description="끝 사유. 열린 구간이면 None")
    closed_at: AwareDatetime | None = Field(
        description="닫기를 기록한 DB 시각. 집계가 새로 닫힌 구간을 찾는 기준. 열린 구간이면 None"
    )

    @property
    def is_open(self) -> bool:
        """열린 구간인지(끝 시각·사유·닫은 시각은 DB 제약으로 함께 있거나 함께 없다)."""
        return self.ended_at is None
