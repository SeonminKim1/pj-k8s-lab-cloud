"""사용량 API(PostgreSQL): 구간 → 일 집계 → API 값이 맞고 다른 유저 값이 섞이지 않는다.

`docs/018-api-usage/spec.md` "테스트 범위"의 마지막 행. 앱은 실제 lifespan(테스트 DB)으로 띄운다.
"""

from datetime import datetime
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import AsyncEngine

from src import main
from src.repository.daily_usage_repository import DailyUsageRepository
from tests.fakes import FakeTenantRepository
from tests.integration.daily_usage_support import aggregate_all, insert_segment

# 테스트 입력은 한국 시각으로 직접 적는다(코드의 시간대 상수를 쓰면 상수가 틀려도 통과한다).
_KST = ZoneInfo("Asia/Seoul")
pytestmark = pytest.mark.integration

_PASSWORD = "correct-horse-battery"
_UID_A = "0b8e3f1a-0000-4000-8000-00000000000a"
_UID_B = "0b8e3f1a-0000-4000-8000-00000000000b"
_UID_C = "0b8e3f1a-0000-4000-8000-00000000000c"
_UID_BOB = "0b8e3f1a-0000-4000-8000-0000000000ff"
_HOUR_MS = 3_600_000


def _at(day: int, hour: int, minute: int = 0, month: int = 12) -> datetime:
    return datetime(2026, month, day, hour, minute, tzinfo=_KST)


def _login(client: TestClient, email: str) -> tuple[str, dict[str, str]]:
    """가입·로그인을 실제 API로 거쳐 (유저 ID, Bearer 헤더)를 돌려준다."""
    body = {"email": email, "password": _PASSWORD}
    user_id = client.post("/api/v1/auth/signup", json=body).json()["id"]
    token = client.post("/api/v1/auth/login", json=body).json()["access_token"]
    return user_id, {"Authorization": f"Bearer {token}"}


async def test_usage_matches_aggregated_segments(
    app_databases: FakeTenantRepository, engine: AsyncEngine
) -> None:
    with TestClient(main.app) as client:
        alice, alice_headers = _login(client, "alice@example.com")
        bob, _ = _login(client, "bob@example.com")

        # alice: 자정을 걸친 구간(A), 지우고 같은 이름으로 다시 만든 workspace(B, 단가 200),
        # 열린 구간(C, 마지막 확인까지 잠정), 전달 구간(A). bob: 같은 날짜의 구간.
        await insert_segment(
            engine,
            uid=_UID_A,
            started_at=_at(1, 23),
            end_at=_at(2, 1, 30),
            owner_id=alice,
        )
        await insert_segment(
            engine,
            uid=_UID_B,
            started_at=_at(5, 10),
            end_at=_at(5, 11),
            unit_price=200,
            owner_id=alice,
        )
        await insert_segment(
            engine,
            uid=_UID_C,
            started_at=_at(7, 9),
            end_at=_at(7, 10),
            closed=False,
            name="other",
            owner_id=alice,
        )
        await insert_segment(
            engine,
            uid=_UID_A,
            started_at=_at(30, 10, month=11),
            end_at=_at(30, 11, month=11),
            owner_id=alice,
        )
        await insert_segment(
            engine, uid=_UID_BOB, started_at=_at(2, 9), end_at=_at(2, 12), owner_id=bob
        )
        await aggregate_all(DailyUsageRepository(engine))

        response = client.get(
            "/api/v1/usage", headers=alice_headers, params={"month": "2026-12"}
        )
        november = client.get(
            "/api/v1/usage", headers=alice_headers, params={"month": "2026-11"}
        )

    assert response.status_code == 200
    body = response.json()
    used = {day["date"]: day for day in body["days"] if day["usage_ms"]}
    assert used == {
        "2026-12-01": {"date": "2026-12-01", "usage_ms": _HOUR_MS, "amount": "100.00"},
        "2026-12-02": {
            "date": "2026-12-02",
            "usage_ms": _HOUR_MS * 3 // 2,
            "amount": "150.00",
        },
        "2026-12-05": {"date": "2026-12-05", "usage_ms": _HOUR_MS, "amount": "200.00"},
        "2026-12-07": {"date": "2026-12-07", "usage_ms": _HOUR_MS, "amount": "100.00"},
    }
    assert len(body["days"]) == 31
    # bob의 3시간(12/2)은 섞이지 않는다.
    assert body["total"] == {"usage_ms": _HOUR_MS * 9 // 2, "amount": "550.00"}
    assert body["workspaces"] == [
        {
            "name": "ml-practice",
            "first_date": "2026-12-01",
            "last_date": "2026-12-02",
            "usage_ms": _HOUR_MS * 5 // 2,
            "amount": "250.00",
        },
        {
            "name": "ml-practice",
            "first_date": "2026-12-05",
            "last_date": "2026-12-05",
            "usage_ms": _HOUR_MS,
            "amount": "200.00",
        },
        {
            "name": "other",
            "first_date": "2026-12-07",
            "last_date": "2026-12-07",
            "usage_ms": _HOUR_MS,
            "amount": "100.00",
        },
    ]
    # 전달 구간은 11월에만 보인다.
    assert november.json()["total"] == {"usage_ms": _HOUR_MS, "amount": "100.00"}
