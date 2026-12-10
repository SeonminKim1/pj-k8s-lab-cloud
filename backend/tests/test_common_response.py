from datetime import UTC, datetime, timedelta, timezone

from pydantic import BaseModel

from src.schemas.common_response import ResponseDatetime
from src.schemas.user_response import USER_RESPONSE_EXAMPLE, UserResponse


class _Model(BaseModel):
    at: ResponseDatetime


# JSON에서는 UTC·밀리초 3자리·Z 표기로 나간다.
def test_millis_z() -> None:
    value = datetime(2026, 12, 10, 9, 30, 0, 123000, tzinfo=UTC)
    assert _Model(at=value).model_dump(mode="json") == {
        "at": "2026-12-10T09:30:00.123Z"
    }


# 밀리초가 0이어도 3자리를 쓰고, 다른 시간대는 UTC로 바꾼다.
def test_zero_millis_and_offset() -> None:
    value = datetime(2026, 12, 10, 18, 30, tzinfo=timezone(timedelta(hours=9)))
    assert _Model(at=value).model_dump(mode="json") == {
        "at": "2026-12-10T09:30:00.000Z"
    }


# 응답 example은 실제 직렬화 결과와 같은 형식이다.
def test_user_example_round_trip() -> None:
    model = UserResponse.model_validate(USER_RESPONSE_EXAMPLE)
    assert model.model_dump(mode="json") == USER_RESPONSE_EXAMPLE
