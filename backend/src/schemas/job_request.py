"""job 라우터의 요청 모델과 `/docs` 요청 example."""

from typing import Any, Literal

from pydantic import BaseModel, Field

from src.models.job_models import JobSize, JobType
from src.models.k8s_names import JobName


class CreateJobRequest(BaseModel):
    """job 생성 요청. 정의되지 않은 필드(`owner_id` 등)는 무시한다.

    필드 선언 순서가 검증 에러 우선순위다. 여러 필드가 함께 틀리면 첫 필드의 코드만 나가므로,
    콘솔이 직접 입력받는 `name`을 맨 앞에 둔다(spec "Request").
    """

    name: JobName = Field(
        description="job 이름. DNS-1035 label: 영소문자로 시작, 영소문자·숫자·'-'만, "
        "영소문자나 숫자로 끝나는 1~30자. 삭제되지 않은 자기 job끼리 중복 불가"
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
