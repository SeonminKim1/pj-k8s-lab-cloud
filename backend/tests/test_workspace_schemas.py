from datetime import UTC, datetime
from typing import Any

import pytest
from pydantic import ValidationError

from src.core.exception.my_exception import ErrorEnum
from src.core.exception.validation import error_for_validation
from src.models.workspace_models import (
    Workspace,
    WorkspaceDesiredState,
    WorkspacePhase,
    WorkspaceSize,
    WorkspaceSpec,
    WorkspaceStatus,
    WorkspaceType,
)
from src.schemas.workspace_request import (
    CREATE_WORKSPACE_EXAMPLES,
    CreateWorkspaceRequest,
)
from src.schemas.workspace_response import (
    WORKSPACE_DETAIL_RESPONSE_EXAMPLE,
    WORKSPACE_LIST_RESPONSE_EXAMPLE,
    WORKSPACE_RESPONSE_EXAMPLE,
    WORKSPACE_STOP_RESPONSE_EXAMPLE,
    DesiredStateValue,
    StopReasonValue,
    WorkspaceDetailResponse,
    WorkspaceListResponse,
    WorkspaceResponse,
    WorkspaceStatusValue,
    response_status,
    response_stop_reason,
)
from src.services.workspace_access import is_token

_CREATED = datetime(2026, 12, 17, 9, 30, 0, tzinfo=UTC)


def _workspace(
    *,
    phase: WorkspacePhase | None = None,
    reason: str | None = None,
    deleting: bool = False,
    desired_state: WorkspaceDesiredState = WorkspaceDesiredState.RUNNING,
    url: str | None = None,
    generation: int = 1,
    idle_stopped_generation: int | None = None,
) -> Workspace:
    return Workspace(
        name="ml-practice",
        namespace="user-u3f9c2a1b7d0e",
        uid="0b8e3f1a-0000-4000-8000-000000000001",
        generation=generation,
        idle_stopped_generation=idle_stopped_generation,
        created_at=_CREATED,
        deleting=deleting,
        spec=WorkspaceSpec(
            type=WorkspaceType.NOTEBOOK,
            size=WorkspaceSize.MEDIUM,
            desired_state=desired_state,
        ),
        status=WorkspaceStatus(phase=phase, reason=reason, url=url),
    )


def _first_error(body: Any) -> ErrorEnum:
    """요청 모델 검증 에러를 FastAPI가 붙이는 것처럼 ("body", ...) loc로 바꿔 코드를 고른다."""
    with pytest.raises(ValidationError) as exc_info:
        CreateWorkspaceRequest.model_validate(body)
    errors = [{"loc": ("body", *e["loc"])} for e in exc_info.value.errors()]
    return error_for_validation(errors)


# 응답 상태 값은 CR phase를 소문자로 바꾼 것에 `deleting`을 더한 것이다(값을 따로 적지 않는다).
def test_status_values_come_from_phase() -> None:
    expected = [phase.value.lower() for phase in WorkspacePhase] + ["deleting"]
    assert [member.value for member in WorkspaceStatusValue] == expected


# 응답 desired_state 값은 CR desiredState를 소문자로 바꾼 것이다.
def test_desired_state_values_come_from_spec() -> None:
    expected = [state.value.lower() for state in WorkspaceDesiredState]
    assert [member.value for member in DesiredStateValue] == expected


# spec "상태 계산" 표의 줄마다.
@pytest.mark.parametrize(
    ("phase", "deleting", "expected"),
    [
        (None, False, "pending"),  # operator가 아직 안 씀
        (WorkspacePhase.PENDING, False, "pending"),
        (WorkspacePhase.RUNNING, False, "running"),
        (WorkspacePhase.STOPPED, False, "stopped"),
        (WorkspacePhase.FAILED, False, "failed"),
        (None, True, "deleting"),  # 정리 중이면 phase와 상관없이
        (WorkspacePhase.RUNNING, True, "deleting"),
        (WorkspacePhase.FAILED, True, "deleting"),
    ],
)
def test_response_status(
    phase: WorkspacePhase | None, deleting: bool, expected: str
) -> None:
    assert response_status(_workspace(phase=phase, deleting=deleting)) == expected


# CR에서 공개 필드만 옮기고, 상태·원하는 상태는 소문자다. 내부 값은 담지 않는다.
def test_from_workspace() -> None:
    response = WorkspaceResponse.from_workspace(
        _workspace(desired_state=WorkspaceDesiredState.STOPPED)
    )
    assert response.model_dump(mode="json") == {
        "name": "ml-practice",
        "type": "notebook",
        "size": "medium",
        "desired_state": "stopped",
        "status": "pending",
        "reason": None,
        "stop_reason": "user",
        "url": None,
        "created_at": "2026-12-17T09:30:00.000Z",
    }


_RUNNING = WorkspaceDesiredState.RUNNING
_STOPPED = WorkspaceDesiredState.STOPPED


# 멈춘 이유(spec "값 계산" 표). generation은 3이다.
@pytest.mark.parametrize(
    ("desired_state", "deleting", "idle_generation", "expected"),
    [
        (_STOPPED, True, 3, None),  # 정리 중이면 annotation이 맞아도 null
        (_STOPPED, True, None, None),
        (_RUNNING, False, None, None),
        (_RUNNING, False, 3, None),  # Running이면 annotation과 상관없이 null
        (_STOPPED, False, 3, StopReasonValue.IDLE),
        (
            _STOPPED,
            False,
            None,
            StopReasonValue.USER,
        ),  # annotation 없음(이 기능 전 중지 포함)
        (_STOPPED, False, 2, StopReasonValue.USER),  # 유휴 중지 뒤 유저가 시작·중지
    ],
)
def test_response_stop_reason(
    desired_state: WorkspaceDesiredState,
    deleting: bool,
    idle_generation: int | None,
    expected: StopReasonValue | None,
) -> None:
    workspace = _workspace(
        desired_state=desired_state,
        deleting=deleting,
        generation=3,
        idle_stopped_generation=idle_generation,
    )
    assert response_stop_reason(workspace) is expected
    assert WorkspaceResponse.from_workspace(workspace).stop_reason is expected


# 실제 상태와 상관없이 원하는 상태로 정한다(멈추는 중의 running·pending, failed).
@pytest.mark.parametrize(
    "phase",
    [None, WorkspacePhase.PENDING, WorkspacePhase.RUNNING, WorkspacePhase.FAILED],
)
def test_stop_reason_regardless_of_phase(phase: WorkspacePhase | None) -> None:
    idle = _workspace(
        phase=phase, desired_state=_STOPPED, generation=3, idle_stopped_generation=3
    )
    assert response_stop_reason(idle) is StopReasonValue.IDLE
    user = _workspace(phase=phase, desired_state=_STOPPED, generation=3)
    assert response_stop_reason(user) is StopReasonValue.USER


# annotation이 ASCII 숫자가 아니면 유휴 중지가 아니다(CR 원본에서 읽는 경로).
@pytest.mark.parametrize("annotation", ["abc", "-3", "3.0", "３", ""])
def test_stop_reason_rejects_bad_annotation(annotation: str) -> None:
    workspace = Workspace.from_k8s(
        {
            "metadata": {
                "name": "ml-practice",
                "namespace": "user-u3f9c2a1b7d0e",
                "uid": "0b8e3f1a-0000-4000-8000-000000000001",
                "generation": 3,
                "creationTimestamp": "2026-12-17T09:30:00Z",
                "annotations": {"k8slab.io/idle-stopped-generation": annotation},
            },
            "spec": {"type": "notebook", "size": "small", "desiredState": "Stopped"},
        }
    )
    assert response_stop_reason(workspace) is StopReasonValue.USER


_URL = "http://w0123456789abcdef.127.0.0.1.sslip.io:8080/"
_TOKEN = "t" * 43


# url은 status.url을 그대로 싣는다. 상태와 상관없이 실리고, 정리 중이어도 같다.
@pytest.mark.parametrize(
    ("phase", "deleting"),
    [
        (None, False),
        (WorkspacePhase.RUNNING, False),
        (WorkspacePhase.STOPPED, False),
        (WorkspacePhase.FAILED, False),
        (WorkspacePhase.RUNNING, True),
    ],
)
def test_url_regardless_of_status(phase: WorkspacePhase | None, deleting: bool) -> None:
    workspace = _workspace(phase=phase, deleting=deleting, url=_URL)
    assert WorkspaceResponse.from_workspace(workspace).url == _URL


# 상세는 목록 항목의 필드 전부에 token을 더한다. 토큰이 없으면 null이다.
@pytest.mark.parametrize("token", [_TOKEN, None])
def test_detail_adds_token(token: str | None) -> None:
    workspace = _workspace(phase=WorkspacePhase.RUNNING, url=_URL)
    detail = WorkspaceDetailResponse.from_workspace_with_token(workspace, token=token)
    base = WorkspaceResponse.from_workspace(workspace).model_dump(mode="json")
    assert detail.model_dump(mode="json") == {**base, "token": token}


# 토큰 원문은 repr에 나오지 않는다(예외·디버그 출력으로 새지 않게).
def test_detail_repr_hides_token() -> None:
    workspace = _workspace(phase=WorkspacePhase.RUNNING, url=_URL)
    detail = WorkspaceDetailResponse.from_workspace_with_token(workspace, token=_TOKEN)
    assert _TOKEN not in repr(detail)
    assert _TOKEN not in str(detail)


# 목록 항목 모델에는 token 필드가 없다(토큰은 상세에만).
def test_list_item_has_no_token() -> None:
    assert "token" not in WorkspaceResponse.model_fields


# reason은 응답 상태가 failed일 때만 나간다. 정리 중이면 phase가 Failed여도 null이다.
@pytest.mark.parametrize(
    ("phase", "deleting", "expected"),
    [
        (WorkspacePhase.FAILED, False, "quota_exceeded"),
        (WorkspacePhase.FAILED, True, None),
        (
            WorkspacePhase.RUNNING,
            False,
            None,
        ),  # 낡은 reason이 남아 있어도 내보내지 않는다
    ],
)
def test_reason_only_when_failed(
    phase: WorkspacePhase, deleting: bool, expected: str | None
) -> None:
    workspace = _workspace(phase=phase, reason="quota_exceeded", deleting=deleting)
    assert WorkspaceResponse.from_workspace(workspace).reason == expected


# 크기를 생략하면 small이고, type은 WorkspaceType 값으로 받는다. 정의되지 않은 필드는 버린다.
def test_default_size_and_extra_ignored() -> None:
    request = CreateWorkspaceRequest.model_validate(
        {
            "name": "ml-practice",
            "type": "notebook",
            "owner_id": "intruder",
            "desired_state": "stopped",
        }
    )
    assert request.size is WorkspaceSize.SMALL
    assert request.type is WorkspaceType.NOTEBOOK
    assert set(request.model_dump()) == {"name", "type", "size"}


# 각 필드 하나만 틀리면 그 필드의 코드다.
@pytest.mark.parametrize(
    ("body", "expected"),
    [
        ({"type": "notebook"}, ErrorEnum.WORKSPACE_INVALID_NAME),
        ({"name": "Ab", "type": "notebook"}, ErrorEnum.WORKSPACE_INVALID_NAME),
        ({"name": "a" * 31, "type": "notebook"}, ErrorEnum.WORKSPACE_INVALID_NAME),
        ({"name": "", "type": "notebook"}, ErrorEnum.WORKSPACE_INVALID_NAME),
        ({"name": "1a", "type": "notebook"}, ErrorEnum.WORKSPACE_INVALID_NAME),
        ({"name": "a-", "type": "notebook"}, ErrorEnum.WORKSPACE_INVALID_NAME),
        ({"name": "a b", "type": "notebook"}, ErrorEnum.WORKSPACE_INVALID_NAME),
        ({"name": 1, "type": "notebook"}, ErrorEnum.WORKSPACE_INVALID_NAME),
        ({"name": "ok"}, ErrorEnum.INVALID_PARAMETER),
        ({"name": "ok", "type": "web"}, ErrorEnum.INVALID_PARAMETER),
        (
            {"name": "ok", "type": "notebook", "size": "huge"},
            ErrorEnum.INVALID_PARAMETER,
        ),
    ],
)
def test_field_error_codes(body: Any, expected: ErrorEnum) -> None:
    assert _first_error(body) is expected


# 여러 필드가 함께 틀리면 선언 순서(name → type → size)상 첫 필드의 코드다.
@pytest.mark.parametrize(
    ("body", "expected"),
    [
        (
            {"name": "Bad", "type": "web", "size": "huge"},
            ErrorEnum.WORKSPACE_INVALID_NAME,
        ),
        ({"name": "ok", "type": "web", "size": "huge"}, ErrorEnum.INVALID_PARAMETER),
    ],
)
def test_first_field_wins(body: Any, expected: ErrorEnum) -> None:
    assert _first_error(body) is expected


# 요청 example은 요청 모델로 통과한다.
@pytest.mark.parametrize("name", list(CREATE_WORKSPACE_EXAMPLES))
def test_request_examples_are_valid(name: str) -> None:
    CreateWorkspaceRequest.model_validate(CREATE_WORKSPACE_EXAMPLES[name]["value"])


# 응답 example은 응답 모델로 검증되고, 직렬화해도 같은 값이다.
def test_response_examples_are_valid() -> None:
    response = WorkspaceResponse.model_validate(WORKSPACE_RESPONSE_EXAMPLE)
    assert response.model_dump(mode="json") == WORKSPACE_RESPONSE_EXAMPLE
    listing = WorkspaceListResponse.model_validate(WORKSPACE_LIST_RESPONSE_EXAMPLE)
    assert listing.model_dump(mode="json") == WORKSPACE_LIST_RESPONSE_EXAMPLE
    detail = WorkspaceDetailResponse.model_validate(WORKSPACE_DETAIL_RESPONSE_EXAMPLE)
    assert detail.model_dump(mode="json") == WORKSPACE_DETAIL_RESPONSE_EXAMPLE
    assert is_token(WORKSPACE_DETAIL_RESPONSE_EXAMPLE["token"])
    stop = WorkspaceResponse.model_validate(WORKSPACE_STOP_RESPONSE_EXAMPLE)
    assert stop.model_dump(mode="json") == WORKSPACE_STOP_RESPONSE_EXAMPLE


# Failed인데 operator가 reason을 아직 쓰지 않았으면 null이다.
def test_failed_without_reason() -> None:
    workspace = _workspace(phase=WorkspacePhase.FAILED)
    assert WorkspaceResponse.from_workspace(workspace).reason is None
