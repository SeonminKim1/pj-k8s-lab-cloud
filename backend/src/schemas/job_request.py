"""job 라우터의 요청 모델과 `/docs` 요청·쿼리·경로 example."""

from typing import Annotated, Any, Literal

from fastapi import Path, Query
from pydantic import BaseModel, Field

from src.models.job_models import JobSize, JobStatus, JobType
from src.models.k8s_names import JOB_NAME_RULE, JobName


class CreateJobRequest(BaseModel):
    """job 생성 요청. 정의되지 않은 필드(`owner_id` 등)는 무시한다.

    필드 선언 순서가 검증 에러 우선순위다. 여러 필드가 함께 틀리면 첫 필드의 코드만 나가므로,
    콘솔이 직접 입력받는 `name`을 맨 앞에 둔다(spec "Request").
    """

    name: JobName = Field(
        description=f"{JOB_NAME_RULE} 삭제되지 않은 자기 job끼리 중복 불가"
    )
    # 타입이 하나뿐이라 유니언이 아니라 Literal로 둔다(유니언은 에러 loc에 타입 이름이 끼어
    # 필드별 코드가 깨진다). JobType 전체가 아니라 값 하나만 허용해, enum이 늘어도 요청이
    # 바로 열리지 않게 한다.
    type: Literal[JobType.NOTEBOOK] = Field(description="job 타입. 지금은 `notebook`만")
    size: JobSize = Field(
        default=JobSize.SMALL,
        description="크기 프리셋(`small`, `medium`, `large`). 생략하면 `small`",
    )


CREATE_JOB_EXAMPLES: dict[str, Any] = {
    "required": {
        "summary": "필수 필드만(크기는 small)",
        "value": {"name": "ml-practice", "type": "notebook"},
    },
    "all": {
        "summary": "모든 필드",
        "value": {"name": "ml-practice", "type": "notebook", "size": "medium"},
    },
}

# 목록 API의 `status` 쿼리 example. 쿼리가 하나뿐이라 요청 모델은 두지 않는다.
# 전체 목록은 쿼리를 생략하면 되므로 example에 넣지 않는다.
LIST_JOBS_STATUS_EXAMPLES: dict[str, Any] = {
    "failed": {"summary": "실패한 job만", "value": "failed"},
    "running": {"summary": "실행 중인 job만", "value": "running"},
}

# 목록 API의 `status` 쿼리. 라우터는 `models/`를 직접 참조하지 않으므로 타입을 여기서 연다.
# 파이썬 이름과 상관없이 쿼리 이름은 alias `status`다.
ListJobsStatusQuery = Annotated[
    JobStatus | None,
    Query(
        alias="status",
        description="이 상태의 job만 돌려준다. 생략하면 전체",
        openapi_examples=LIST_JOBS_STATUS_EXAMPLES,
    ),
]


# 상세의 경로 example. 값은 응답 example의 `id`와 같다.
JOB_ID_PATH_EXAMPLES: dict[str, Any] = {
    "job": {"summary": "job ID", "value": "6758a1f2c3d4e5f6a7b8c9d0"},
}

# 경로의 job ID. 길이·패턴 제약을 걸지 않는다. 걸면 FastAPI가 400을 내,
# 잘못된 ID도 없는 ID와 같은 404라는 규칙이 깨진다(형식은 저장소가 본다).
JobIdPath = Annotated[
    str,
    Path(
        description="job ID(소문자 16진수 24자). 형식이 틀려도 404",
        openapi_examples=JOB_ID_PATH_EXAMPLES,
    ),
]
