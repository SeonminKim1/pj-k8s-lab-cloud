from datetime import UTC, datetime

import pytest
from pydantic import ValidationError

from src.models.job_models import (
    DesiredState,
    Job,
    JobSize,
    JobStatus,
    JobType,
    NotebookTemplate,
)
from src.models.workspace_models import WorkspaceSize

_NOW = datetime(2026, 12, 10, 0, 0, 0, tzinfo=UTC)


# 테스트용 job 필드 기본값. 각 테스트가 필요한 값만 덮어쓴다.
def _job_fields(**overrides: object) -> dict[str, object]:
    fields: dict[str, object] = {
        "id": "a" * 24,
        "owner_id": "alice",
        "namespace": "user-alice",
        "name": "my-notebook",
        "type": JobType.NOTEBOOK,
        "template": NotebookTemplate(size=JobSize.SMALL),
        "resources": [],
        "slot": 0,
        "desired_state": DesiredState.RUNNING,
        "status": JobStatus.PENDING,
        "created_at": _NOW,
        "updated_at": _NOW,
    }
    fields.update(overrides)
    return fields


# 정상 값으로 job 모델을 만들 수 있다.
def test_job_valid() -> None:
    job = Job(**_job_fields())
    assert job.namespace == "user-alice"
    assert job.is_deleted is False


# 네임스페이스가 소유자 전용 이름과 다르면 거절한다.
def test_job_rejects_foreign_namespace() -> None:
    with pytest.raises(ValidationError):
        Job(**_job_fields(namespace="user-bob"))


# 시각은 시간대가 있는 값만 받는다(UTC 규칙).
def test_job_rejects_naive_datetime() -> None:
    with pytest.raises(ValidationError):
        Job(**_job_fields(created_at=datetime(2026, 12, 10)))


# 슬롯은 0~9만 허용한다.
@pytest.mark.parametrize("slot", [-1, 10])
def test_job_rejects_slot_out_of_range(slot: int) -> None:
    with pytest.raises(ValidationError):
        Job(**_job_fields(slot=slot))


# job 크기와 workspace 크기는 값이 같다(프리셋을 workspace 쪽에서 찾는다).
def test_job_size_matches_workspace_size() -> None:
    assert [size.value for size in JobSize] == [size.value for size in WorkspaceSize]
