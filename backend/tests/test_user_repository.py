from typing import cast

from pymongo.asynchronous.database import AsyncDatabase

from src.models.k8s_names import is_user_id
from src.repository.user_repository import UserRepository


# 새 ID는 유저 ID 형식 규칙을 만족하고(13자) 매번 다르다. DB에는 붙지 않는다.
def test_new_id_format() -> None:
    repository = UserRepository(cast(AsyncDatabase, {"users": object()}))
    ids = {repository.new_id() for _ in range(100)}
    assert len(ids) == 100
    assert all(is_user_id(user_id) and len(user_id) == 13 for user_id in ids)
