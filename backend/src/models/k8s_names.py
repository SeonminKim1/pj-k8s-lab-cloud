"""쿠버네티스 리소스 이름에 들어가는 값의 형식 규칙. 이 규칙은 이 모듈에만 정의한다."""

import re
from typing import Annotated

from pydantic import AfterValidator

# 유저 ID: 네임스페이스 `user-{id}`에 들어가므로 소문자·숫자·`-`, 영숫자로 시작·끝.
# 네임스페이스 이름 한도 63자에서 접두사 `user-`(5자)를 뺀 58자까지.
USER_ID_MAX_LENGTH = 58
# 패턴 문자열은 CRD의 CEL 규칙과 비교하려고 공개한다(앵커 없이 전체 일치로 쓴다).
USER_ID_PATTERN = r"[a-z0-9]([-a-z0-9]*[a-z0-9])?"
_USER_ID_RE = re.compile(USER_ID_PATTERN)

# workspace 이름: DNS-1035 label(소문자로 시작, 영숫자로 끝). 접속 URL 호스트를 위해 30자로 제한한다.
WORKSPACE_NAME_MAX_LENGTH = 30
WORKSPACE_NAME_PATTERN = r"[a-z]([-a-z0-9]*[a-z0-9])?"
_WORKSPACE_NAME_RE = re.compile(WORKSPACE_NAME_PATTERN)
WORKSPACE_NAME_RULE = (
    f"workspace 이름은 1~{WORKSPACE_NAME_MAX_LENGTH}자이고, 영소문자로 시작해 영소문자나 숫자로 끝나야 하며,"
    " 영소문자·숫자·'-'만 쓸 수 있습니다."
)

# job 이름은 workspace 이름과 같은 규칙이다(`api-workspace`에서 job을 없앤다).
JOB_NAME_MAX_LENGTH = WORKSPACE_NAME_MAX_LENGTH
# 유저에게 보이는 job 이름 규칙 설명. 검증 에러·API 에러 메시지·`/docs`가 함께 쓴다.
JOB_NAME_RULE = (
    f"job 이름은 1~{JOB_NAME_MAX_LENGTH}자이고, 영소문자로 시작해 영소문자나 숫자로 끝나야 하며,"
    " 영소문자·숫자·'-'만 쓸 수 있습니다."
)

NAMESPACE_PREFIX = "user-"

# operator가 만드는 모든 리소스에 붙이는 라벨. 값은 field manager·서비스 계정 이름과 같다.
MANAGED_BY_LABEL = "app.kubernetes.io/managed-by"
OPERATOR_NAME = "k8slab-operator"

# 네임스페이스 이름: DNS-1123 label(소문자·숫자·`-`, 영숫자로 시작·끝, 63자 이하).
_NAMESPACE_NAME_RE = re.compile(r"[a-z0-9]([-a-z0-9]*[a-z0-9])?")
NAMESPACE_NAME_MAX_LENGTH = 63

# 라벨 키 `[접두사/]이름`과 값의 문법(쿠버네티스 라벨 규칙).
# 이름·값: 63자 이하, 영숫자로 시작·끝, 가운데는 영숫자·`-`·`_`·`.`. 값은 빈 문자열도 된다.
# 접두사: DNS-1123 subdomain(소문자 label을 `.`으로 이음, 253자 이하).
_LABEL_NAME_RE = re.compile(r"[A-Za-z0-9]([-A-Za-z0-9_.]*[A-Za-z0-9])?")
_LABEL_PREFIX_RE = re.compile(
    r"[a-z0-9]([-a-z0-9]*[a-z0-9])?(\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*"
)
LABEL_NAME_MAX_LENGTH = 63
LABEL_PREFIX_MAX_LENGTH = 253

# 이미지 태그: Docker 태그 문법(영숫자·`_`로 시작, 영숫자·`_.-`, 최대 128자).
_IMAGE_TAG_PATTERN = re.compile(r"[A-Za-z0-9_][A-Za-z0-9_.-]{0,127}")


def is_user_id(value: str) -> bool:
    """유저 ID 형식이면 True."""
    return len(value) <= USER_ID_MAX_LENGTH and _USER_ID_RE.fullmatch(value) is not None


def is_workspace_name(value: str) -> bool:
    """workspace 이름 형식(DNS-1035 label, 1~30자)이면 True."""
    return (
        len(value) <= WORKSPACE_NAME_MAX_LENGTH
        and _WORKSPACE_NAME_RE.fullmatch(value) is not None
    )


def is_job_name(value: str) -> bool:
    """job 이름 형식이면 True. workspace 이름 규칙과 같다."""
    return is_workspace_name(value)


def is_image_ref(value: str) -> bool:
    """이미지 참조에 고정 태그가 있으면 True. 태그 없음·`latest`·다이제스트 참조는 False."""
    # 다이제스트(`@sha256:...`)는 쓰지 않는다. 그 안의 `:`를 태그로 오인하지 않게 먼저 거절한다.
    if "@" in value:
        return False
    # 레지스트리 포트(`host:5000/img`)와 구분하려고 마지막 경로 조각에서만 태그를 찾는다.
    last_segment = value.rsplit("/", 1)[-1]
    if ":" not in last_segment:
        return False
    repository, tag = last_segment.rsplit(":", 1)
    return (
        bool(repository)
        and _IMAGE_TAG_PATTERN.fullmatch(tag) is not None
        and tag.lower() != "latest"
    )


def is_namespace_name(value: str) -> bool:
    """네임스페이스 이름 형식(DNS-1123 label, 1~63자)이면 True."""
    return (
        len(value) <= NAMESPACE_NAME_MAX_LENGTH
        and _NAMESPACE_NAME_RE.fullmatch(value) is not None
    )


def _is_label_name(value: str) -> bool:
    """라벨 키의 이름 부분 또는 비어 있지 않은 라벨 값의 문법이면 True."""
    return (
        len(value) <= LABEL_NAME_MAX_LENGTH
        and _LABEL_NAME_RE.fullmatch(value) is not None
    )


def is_label_key(value: str) -> bool:
    """라벨 키(`[접두사/]이름`) 문법이면 True."""
    prefix, slash, name = value.rpartition("/")
    if slash and not (
        len(prefix) <= LABEL_PREFIX_MAX_LENGTH
        and _LABEL_PREFIX_RE.fullmatch(prefix) is not None
    ):
        return False
    return _is_label_name(name)


def is_label_value(value: str) -> bool:
    """라벨 값 문법이면 True. 빈 문자열도 된다."""
    return value == "" or _is_label_name(value)


def validate_user_id(value: str) -> str:
    """유저 ID 형식이 아니면 ValueError. Pydantic 검증기로도 쓴다."""
    if not is_user_id(value):
        raise ValueError(
            "유저 ID는 소문자·숫자·'-'만, 영숫자로 시작·끝, 1~58자여야 합니다."
        )
    return value


def validate_workspace_name(value: str) -> str:
    """workspace 이름 형식이 아니면 ValueError. Pydantic 검증기로도 쓴다."""
    if not is_workspace_name(value):
        raise ValueError(WORKSPACE_NAME_RULE)
    return value


def validate_job_name(value: str) -> str:
    """job 이름 형식이 아니면 ValueError. Pydantic 검증기로도 쓴다."""
    if not is_job_name(value):
        raise ValueError(JOB_NAME_RULE)
    return value


def validate_image_ref(value: str) -> str:
    """이미지 참조에 고정 태그가 없거나 `latest`면 ValueError."""
    if not is_image_ref(value):
        raise ValueError(
            f"이미지는 고정 태그가 필요합니다(latest·태그 없음 금지): {value}"
        )
    return value


def namespace_for(owner_id: str) -> str:
    """유저 전용 네임스페이스 이름."""
    return f"{NAMESPACE_PREFIX}{owner_id}"


# 모델·요청 스키마가 함께 쓰는 검증 타입.
UserId = Annotated[str, AfterValidator(validate_user_id)]
JobName = Annotated[str, AfterValidator(validate_job_name)]
WorkspaceName = Annotated[str, AfterValidator(validate_workspace_name)]
