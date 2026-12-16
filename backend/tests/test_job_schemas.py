from datetime import UTC, datetime
from typing import Any

import pytest
from pydantic import ValidationError

from src.core.exception.my_exception import ErrorEnum
from src.core.exception.validation import error_for_validation
from src.models.job_models import (
    DesiredState,
    Job,
    JobSize,
    JobStatus,
    JobType,
    NotebookTemplate,
)
from src.schemas.job_request import CREATE_JOB_EXAMPLES, CreateJobRequest
from src.schemas.job_response import (
    JOB_LIST_RESPONSE_EXAMPLE,
    JOB_RESPONSE_EXAMPLE,
    JobListResponse,
    JobResponse,
)
from src.services.job_service import render_job_manifests

_NOW = datetime(2026, 12, 11, 9, 30, 0, 123000, tzinfo=UTC)
_JOB_ID = "6758a1f2c3d4e5f6a7b8c9d0"


def _job(job_id: str = _JOB_ID) -> Job:
    template = NotebookTemplate(size=JobSize.MEDIUM)
    return Job(
        id=job_id,
        owner_id="u3f9c2a1b7d0e",
        namespace="user-u3f9c2a1b7d0e",
        name="ml-practice",
        type=JobType.NOTEBOOK,
        template=template,
        resources=render_job_manifests(
            job_id=job_id,
            namespace="user-u3f9c2a1b7d0e",
            name="ml-practice",
            template=template,
            created_at=_NOW,
        ),
        slot=3,
        desired_state=DesiredState.RUNNING,
        status=JobStatus.PENDING,
        created_at=_NOW,
        updated_at=_NOW,
    )


def _first_error(body: Any) -> ErrorEnum:
    """요청 모델 검증 에러를 FastAPI가 붙이는 것처럼 ("body", ...) loc로 바꿔 코드를 고른다."""
    with pytest.raises(ValidationError) as exc_info:
        CreateJobRequest.model_validate(body)
    errors = [{"loc": ("body", *e["loc"])} for e in exc_info.value.errors()]
    return error_for_validation(errors)


# 크기를 생략하면 small이고, type은 JobType 값으로 받는다. 정의되지 않은 필드는 버린다.
def test_default_size_and_extra_ignored() -> None:
    request = CreateJobRequest.model_validate(
        {"name": "ml-practice", "type": "notebook", "owner_id": "intruder"}
    )
    assert request.size is JobSize.SMALL
    assert request.type is JobType.NOTEBOOK
    assert "owner_id" not in request.model_dump()


# 각 필드 하나만 틀리면 그 필드의 코드다.
@pytest.mark.parametrize(
    ("body", "expected"),
    [
        ({"type": "notebook"}, ErrorEnum.JOB_INVALID_NAME),
        ({"name": "Ab", "type": "notebook"}, ErrorEnum.JOB_INVALID_NAME),
        ({"name": "a" * 31, "type": "notebook"}, ErrorEnum.JOB_INVALID_NAME),
        ({"name": "", "type": "notebook"}, ErrorEnum.JOB_INVALID_NAME),
        ({"name": "1a", "type": "notebook"}, ErrorEnum.JOB_INVALID_NAME),
        ({"name": "a-", "type": "notebook"}, ErrorEnum.JOB_INVALID_NAME),
        ({"name": "a b", "type": "notebook"}, ErrorEnum.JOB_INVALID_NAME),
        ({"name": "ml"}, ErrorEnum.INVALID_PARAMETER),
        ({"name": "ml", "type": "web"}, ErrorEnum.INVALID_PARAMETER),
        (
            {"name": "ml", "type": "notebook", "size": "huge"},
            ErrorEnum.INVALID_PARAMETER,
        ),
    ],
)
def test_single_field_error(body: dict[str, Any], expected: ErrorEnum) -> None:
    assert _first_error(body) is expected


# 여러 필드가 함께 틀리면 선언 순서상 첫 필드인 name의 코드다.
@pytest.mark.parametrize(
    "body",
    [{}, {"name": "Ab", "type": "web", "size": "huge"}, {"type": "x", "size": "y"}],
)
def test_name_error_first(body: dict[str, Any]) -> None:
    assert _first_error(body) is ErrorEnum.JOB_INVALID_NAME


# 응답은 내부 필드(매니페스트·슬롯·네임스페이스·소유자·삭제)를 빼고 size를 펼친다.
def test_from_job() -> None:
    body = JobResponse.from_job(_job()).model_dump(mode="json")
    assert body == {
        "id": _JOB_ID,
        "type": "notebook",
        "name": "ml-practice",
        "size": "medium",
        "desired_state": "running",
        "status": "pending",
        "reason": None,
        "created_at": "2026-12-11T09:30:00.123Z",
        "updated_at": "2026-12-11T09:30:00.123Z",
    }


# 요청 example은 요청 모델을 통과하고, 응답 example은 실제 직렬화 결과와 같은 형식이다.
def test_examples() -> None:
    for example in CREATE_JOB_EXAMPLES.values():
        CreateJobRequest.model_validate(example["value"])
    model = JobResponse.model_validate(JOB_RESPONSE_EXAMPLE)
    assert model.model_dump(mode="json") == JOB_RESPONSE_EXAMPLE


# 목록은 받은 순서를 그대로 유지하고(정렬은 저장소 몫), 항목은 `from_job`과 같다.
def test_from_jobs_keeps_order() -> None:
    first, second = _job("6758a1f2c3d4e5f6a7b8c9d1"), _job("6758a1f2c3d4e5f6a7b8c9d0")
    body = JobListResponse.from_jobs([first, second]).model_dump(mode="json")
    assert [item["id"] for item in body["items"]] == [first.id, second.id]
    assert body["items"][0] == JobResponse.from_job(first).model_dump(mode="json")


# job이 없으면 빈 목록을 담은 객체다.
def test_from_jobs_empty() -> None:
    assert JobListResponse.from_jobs([]).model_dump(mode="json") == {"items": []}


# 목록 응답 example은 실제 직렬화 결과와 같은 형식이다.
def test_list_example() -> None:
    model = JobListResponse.model_validate(JOB_LIST_RESPONSE_EXAMPLE)
    assert model.model_dump(mode="json") == JOB_LIST_RESPONSE_EXAMPLE
