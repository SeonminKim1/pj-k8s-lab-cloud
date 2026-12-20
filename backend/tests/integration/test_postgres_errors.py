"""DB 에러에 쿼리 값이 실리지 않는다(PostgreSQL).

SQLAlchemy 에러 문자열에는 기본으로 `[parameters: ...]`가 붙어, 로그(경고의 `%s`, 스택)에 이메일·비밀번호 해시·
유저 ID가 남는다. 앱 엔진은 `hide_parameters=True`로 만든다(`CLAUDE.md` "비밀번호": 해시는 로그에 남기지 않는다).
"""

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncEngine

pytestmark = pytest.mark.integration

_SECRET = "secret-value-7f3a"


# 실패한 쿼리의 에러 문자열·repr에 넘긴 값이 없다. SQL 문은 남는다(원인 파악용).
# 값과 상관없이 실패하는 쿼리(0으로 나누기)를 쓴다. PostgreSQL 메시지 자체에 값이 들어가는 에러(형 변환 실패,
# 유니크 위반의 DETAIL)는 이 설정으로 숨겨지지 않는다(`docs/design-notes.md` 3.5).
async def test_db_error_hides_parameters(engine: AsyncEngine) -> None:
    with pytest.raises(DBAPIError) as caught:
        async with engine.connect() as connection:
            await connection.execute(
                text("SELECT 1 / 0 WHERE :value IS NOT NULL"), {"value": _SECRET}
            )
    error = caught.value
    assert _SECRET not in str(error)
    assert _SECRET not in repr(error)
    assert "SELECT 1 / 0" in str(error)
