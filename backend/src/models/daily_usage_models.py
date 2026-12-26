"""daily_usage 도메인 모델과 집계 판단(순수 함수): 구간을 한국 날짜로 자르기, 다시 계산할 날짜 범위, 날짜별 합산.

규칙은 `docs/017-component-billing-daily/spec.md` "날짜 범위", "자르기와 금액"이다.
판단을 `services/`가 아니라 여기 두는 이유: 배치 하나를 한 트랜잭션에서 처리하는 집계 저장소
(`repository/daily_usage_repository.py`)가 잠금 안에서 이 함수들을 쓴다. 저장소는 `services/`를 import할 수 없다.
날짜·달의 경계는 `USAGE_TIME_ZONE`(Asia/Seoul) 하나다(`docs/047-domain-usage-kst-day/spec.md`).
계산은 정수(밀리초, 단가 × 밀리초)로만 한다. 원 단위 금액은 표시할 때 `price_ms / 3,600,000`이다.
"""

from collections.abc import Iterable
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field

# 사용량의 날짜·달을 정하는 시간대. 백엔드에서 유일한 정의다(`CLAUDE.md` "시각").
USAGE_TIME_ZONE = "Asia/Seoul"
# 모듈을 읽을 때 만든다. 시간대 자료가 없으면 여기서 실패해 조용히 UTC로 돌아가지 않는다.
USAGE_ZONE = ZoneInfo(USAGE_TIME_ZONE)

_ONE_MS = timedelta(milliseconds=1)
_ONE_DAY = timedelta(days=1)


class UsageSpan(BaseModel):
    """집계에 쓰는 사용 구간 하나. 저장소가 `usage_segments` 행에서 만든다."""

    model_config = ConfigDict(frozen=True)

    id: int = Field(description="구간 ID")
    workspace_uid: str = Field(description="Workspace CR uid")
    owner_id: str = Field(description="유저 ID")
    workspace_name: str = Field(description="workspace 이름(표시용)")
    unit_price: int = Field(description="구간에 스냅샷된 단가(원/시간)")
    started_at: AwareDatetime = Field(description="시작 시각")
    end_at: AwareDatetime = Field(
        description="집계에 넣는 끝. 닫힌 구간은 `ended_at`, 열린 구간은 `last_seen_at`(잠정)"
    )
    closed: bool = Field(description="닫힌 구간인지(열린 구간은 매 집계 다시 계산한다)")


class DailyUsage(BaseModel):
    """`daily_usage` 행 하나: (workspace, 한국 날짜)의 사용 시간과 금액 원본."""

    model_config = ConfigDict(frozen=True)

    workspace_uid: str = Field(description="Workspace CR uid")
    usage_date: date = Field(description="한국 날짜(Asia/Seoul)")
    owner_id: str = Field(description="유저 ID")
    workspace_name: str = Field(description="workspace 이름(표시용)")
    usage_ms: int = Field(description="그 날짜의 사용 시간(밀리초). 0보다 크다")
    price_ms: int = Field(
        description="금액 원본: 조각마다 단가(원/시간) × 밀리초의 합. 원 = price_ms / 3,600,000"
    )


class DailyUsageBatch(BaseModel):
    """집계 배치(또는 여러 배치를 합친) 결과. 로그에 개수만 남긴다."""

    model_config = ConfigDict(frozen=True)

    segments_aggregated: int = Field(
        default=0, description="이번에 반영 표시한 닫힌 구간 수"
    )
    workspaces: int = Field(default=0, description="다시 계산한 workspace 수")
    rows_written: int = Field(default=0, description="upsert한 행 수")
    rows_deleted: int = Field(default=0, description="결과가 없어 지운 행 수")
    rebuilt: bool = Field(
        default=False,
        description="일 집계를 만든 시간대가 달라 이 배치가 모든 행을 지우고 다시 집계를 시작했는지",
    )

    def plus(self, other: "DailyUsageBatch") -> "DailyUsageBatch":
        """두 결과를 더한다(서비스가 배치 결과를 모을 때)."""
        return DailyUsageBatch(
            segments_aggregated=self.segments_aggregated + other.segments_aggregated,
            workspaces=self.workspaces + other.workspaces,
            rows_written=self.rows_written + other.rows_written,
            rows_deleted=self.rows_deleted + other.rows_deleted,
            rebuilt=self.rebuilt or other.rebuilt,
        )


def _utc(value: datetime) -> datetime:
    """시간대가 있는 시각을 UTC로 바꾼다. 시간대가 없으면 버그다(저장소가 읽은 값은 aware)."""
    if value.tzinfo is None or value.utcoffset() is None:
        raise ValueError("시간대가 없는 시각은 집계할 수 없다")
    return value.astimezone(UTC)


def local_date(value: datetime) -> date:
    """시간대가 있는 시각의 한국 날짜."""
    return _utc(value).astimezone(USAGE_ZONE).date()


def day_start(day: date) -> datetime:
    """그 한국 날짜의 0시(UTC로 바꾼 aware 시각). 다음 자정은 `day_start(day + 1일)`이다(24시간 더하기가 아니다)."""
    return datetime.combine(day, time(), tzinfo=USAGE_ZONE).astimezone(UTC)


def span_dates(*, started_at: datetime, end_at: datetime) -> tuple[date, date] | None:
    """구간 [시작, 끝)이 걸친 첫 날짜와 마지막 날짜. 길이가 0 이하면 None(날짜를 만들지 않는다).

    마지막 날짜는 끝에서 1밀리초 뺀 시각의 날짜다(자정에 정확히 끝난 구간은 다음 날짜를 만들지 않는다).
    """
    start, end = _utc(started_at), _utc(end_at)
    if end <= start:
        return None
    return local_date(start), local_date(end - _ONE_MS)


def split_by_day(
    *, started_at: datetime, end_at: datetime, unit_price: int
) -> dict[date, tuple[int, int]]:
    """구간 [시작, 끝)을 한국 자정에서 잘라 날짜 → (밀리초, 단가 × 밀리초). 길이 0이면 빈 dict.

    커서는 UTC로 두고 날짜만 한국 시간으로 얻는다(같은 tzinfo끼리의 뺄셈은 벽시계 계산이라 피한다).
    """
    start, end = _utc(started_at), _utc(end_at)
    pieces: dict[date, tuple[int, int]] = {}
    cursor = start
    while cursor < end:
        # 이 조각은 다음 자정이나 끝 중 이른 쪽까지다.
        day = local_date(cursor)
        piece_end = min(day_start(day + _ONE_DAY), end)
        ms = (piece_end - cursor) // _ONE_MS
        pieces[day] = (ms, unit_price * ms)
        cursor = piece_end
    return pieces


def recompute_range(
    *, targets: Iterable[UsageSpan], existing_last: date | None
) -> tuple[date, date] | None:
    """workspace 하나에서 다시 계산할 날짜 [시작, 끝](SPEC "날짜 범위"). 계산할 날짜가 없으면 None.

    - 시작: 대상 닫힌 구간의 시작 날짜, 대상 열린 구간의 max(시작 날짜, 기존 행 최대 날짜) 중 가장 이른 것.
      열린 구간은 시작이 바뀌지 않으므로 앞선 집계가 쓴 마지막 날짜 이전은 다시 계산해도 같다.
    - 끝: 대상 구간의 마지막 날짜와 기존 행 최대 날짜 중 가장 늦은 것. 잠정 값이 줄어 뒤 날짜에 남은 행을 지우기 위해서다.
    - 길이 0 이하인 구간은 날짜를 만들지 않아 끝에는 넣지 않지만 시작에는 넣는다. 잠정으로 들어갔던 열린 구간이
      길이 0으로 닫혀도(metering이 끝을 시작으로 끌어올림) 그 시작 날짜부터 기존 행까지 다시 계산해 잠정 행을 지운다.
    - 시작이 끝보다 늦으면(거꾸로 된 범위: 날짜를 만드는 구간도, 그 뒤의 기존 행도 없음) 계산할 날짜가 없다.
    """
    starts: list[date] = []
    ends: list[date] = []
    for span in targets:
        first = local_date(span.started_at)
        if span.closed or existing_last is None:
            starts.append(first)
        else:
            starts.append(max(first, existing_last))
        dates = span_dates(started_at=span.started_at, end_at=span.end_at)
        if dates is not None:
            ends.append(dates[1])
    if existing_last is not None:
        ends.append(existing_last)
    if not starts or not ends:
        return None
    start, end = min(starts), max(ends)
    return (start, end) if start <= end else None


def sum_days(
    *, spans: Iterable[UsageSpan], first: date, last: date
) -> list[DailyUsage]:
    """같은 workspace 구간들을 날짜별로 더한다. [first, last] 밖의 조각과 사용 시간 0인 날짜는 뺀다.

    이름·유저 ID는 uid마다 같으므로 아무 구간에서나 가져온다. uid가 섞이면 버그다.
    """
    totals: dict[date, tuple[int, int]] = {}
    owner: tuple[str, str, str] | None = None
    for span in spans:
        identity = (span.workspace_uid, span.owner_id, span.workspace_name)
        if owner is None:
            owner = identity
        elif identity[0] != owner[0]:
            raise ValueError("다른 workspace의 구간을 함께 합칠 수 없다")
        pieces = split_by_day(
            started_at=span.started_at, end_at=span.end_at, unit_price=span.unit_price
        )
        for day, (ms, price_ms) in pieces.items():
            if first <= day <= last:
                usage, price = totals.get(day, (0, 0))
                totals[day] = (usage + ms, price + price_ms)
    if owner is None:
        return []
    uid, owner_id, name = owner
    return [
        DailyUsage(
            workspace_uid=uid,
            usage_date=day,
            owner_id=owner_id,
            workspace_name=name,
            usage_ms=usage,
            price_ms=price,
        )
        for day, (usage, price) in sorted(totals.items())
        if usage > 0
    ]
