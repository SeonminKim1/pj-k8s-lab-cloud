"""`jobs` 컬렉션 접근. ObjectId ↔ 문자열 id 변환은 이 모듈에서만 한다."""

import re
from datetime import datetime
from typing import Any

from bson import ObjectId
from pymongo.asynchronous.database import AsyncDatabase
from pymongo.errors import DuplicateKeyError

from src.models.job_models import Job, JobStatus

COLLECTION_NAME = "jobs"
SLOT_INDEX_NAME = "uniq_owner_slot"
NAME_INDEX_NAME = "uniq_owner_name"
# 삭제되지 않은 문서만 유니크 검사 대상. 삭제하면 슬롯·이름이 바로 반환된다.
_NOT_DELETED = {"is_deleted": False}
# job ID는 소문자 16진수 24자 하나뿐이다(`str(ObjectId)`의 모양).
_JOB_ID_PATTERN = re.compile(r"[0-9a-f]{24}")


class JobSlotConflictError(Exception):
    """같은 유저의 같은 슬롯이 이미 쓰이고 있다(동시 생성). 서비스가 다음 슬롯으로 넘어간다."""


class JobNameConflictError(Exception):
    """같은 유저의 삭제되지 않은 job에 같은 이름이 있다."""


def _to_document(job: Job) -> dict[str, Any]:
    """Job 모델 → MongoDB 문서. 문자열 id를 `_id` ObjectId로 바꾼다."""
    document = job.model_dump()
    document["_id"] = ObjectId(document.pop("id"))
    return document


def _to_object_id(job_id: str) -> ObjectId | None:
    """job ID 형식 검사의 유일한 곳. 소문자 16진수 24자가 아니면 None.

    `ObjectId.is_valid`는 대문자도 받아 같은 job으로 바꾸므로 쓰지 않는다(한 job에 URL이 여럿 생긴다).
    `fullmatch`라 끝의 `\n`도 거절한다(`re.match`의 `$`는 통과시킨다).
    """
    if _JOB_ID_PATTERN.fullmatch(job_id) is None:
        return None
    return ObjectId(job_id)


def _from_document(document: dict[str, Any]) -> Job:
    """MongoDB 문서 → Job 모델. `_id` ObjectId를 문자열 id로 바꾼다(`_to_document`의 반대)."""
    data = dict(document)
    data["id"] = str(data.pop("_id"))
    return Job.model_validate(data)


class JobRepository:
    """`jobs` 컬렉션의 쿼리·쓰기만 담당한다."""

    def __init__(self, db: AsyncDatabase) -> None:
        self._collection = db[COLLECTION_NAME]

    def new_id(self) -> str:
        """새 job ID(ObjectId 16진수 24자). insert 전에 매니페스트 라벨에 쓰려고 미리 만든다."""
        return str(ObjectId())

    async def ensure_indexes(self) -> None:
        """개수 제한·이름 중복을 지키는 부분 유니크 인덱스를 만든다(이미 있으면 그대로)."""
        await self._collection.create_index(
            [("owner_id", 1), ("slot", 1)],
            name=SLOT_INDEX_NAME,
            unique=True,
            partialFilterExpression=_NOT_DELETED,
        )
        await self._collection.create_index(
            [("owner_id", 1), ("name", 1)],
            name=NAME_INDEX_NAME,
            unique=True,
            partialFilterExpression=_NOT_DELETED,
        )

    async def find_used_slots(self, owner_id: str) -> set[int]:
        """유저의 삭제되지 않은 job이 쓰고 있는 슬롯 번호."""
        cursor = self._collection.find(
            {"owner_id": owner_id, **_NOT_DELETED}, {"slot": 1, "_id": 0}
        )
        return {document["slot"] async for document in cursor}

    async def find_active_by_owner(
        self, *, owner_id: str, status: JobStatus | None
    ) -> list[Job]:
        """유저의 삭제되지 않은 job. 최신순(생성 시각, 같으면 _id 내림차순). status가 있으면 그 상태만."""
        # 조건에 `is_deleted: false`를 그대로 넣어야 부분 인덱스(uniq_owner_slot)를 쓴다.
        # 빼거나 `$ne: true`로 바꾸면 쌓여 가는 삭제 문서까지 컬렉션을 훑는다.
        query: dict[str, Any] = {"owner_id": owner_id, **_NOT_DELETED}
        if status is not None:
            query["status"] = status.value
        # 결과가 최대 10개라 인덱스 없이 MongoDB 메모리 정렬로 충분하다.
        # 페이지네이션을 더하면 이 정렬에 (created_at, _id) 범위 조건만 붙인다.
        cursor = self._collection.find(query).sort([("created_at", -1), ("_id", -1)])
        return [_from_document(document) async for document in cursor]

    async def find_active_by_id(self, *, owner_id: str, job_id: str) -> Job | None:
        """소유자의 삭제되지 않은 job 하나. 없음·남의 것·삭제됨·잘못된 ID는 모두 None."""
        object_id = _to_object_id(job_id)
        if object_id is None:
            return None  # 형식이 틀리면 DB를 읽지 않는다.
        # `_id` 조건이라 기본 인덱스로 한 문서만 읽는다. `is_deleted: false`는 목록과 같은 조건이다.
        document = await self._collection.find_one(
            {"_id": object_id, "owner_id": owner_id, **_NOT_DELETED}
        )
        return None if document is None else _from_document(document)

    async def insert(self, job: Job) -> None:
        """job을 저장한다. 유니크 충돌은 어느 인덱스인지 보고 도메인 예외로 바꾼다."""
        try:
            await self._collection.insert_one(_to_document(job))
        except DuplicateKeyError as error:
            # keyPattern으로 충돌한 인덱스를 구분한다(MongoDB 4.2+가 에러 상세에 넣어 준다).
            # 없으면 에러 메시지에 든 인덱스 이름으로 판단한다.
            details = error.details or {}
            key_pattern = details.get("keyPattern", {})
            message = str(details.get("errmsg", error))
            if "slot" in key_pattern or SLOT_INDEX_NAME in message:
                raise JobSlotConflictError from error
            if "name" in key_pattern or NAME_INDEX_NAME in message:
                raise JobNameConflictError from error
            raise

    async def soft_delete(self, *, owner_id: str, job_id: str, now: datetime) -> bool:
        """소유자의 삭제되지 않은 job을 soft delete한다. 갱신했으면 True."""
        # 없음·남의 것·이미 삭제됨·잘못된 ID는 모두 False로 같게 다룬다.
        object_id = _to_object_id(job_id)
        if object_id is None:
            return False
        result = await self._collection.update_one(
            {"_id": object_id, "owner_id": owner_id, **_NOT_DELETED},
            {"$set": {"is_deleted": True, "deleted_at": now, "updated_at": now}},
        )
        return result.modified_count == 1
