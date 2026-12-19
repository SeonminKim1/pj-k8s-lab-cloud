"""workspace 접속 정보(호스트·URL·노트북 토큰)의 값 규칙. 입력만으로 결과가 정해지는 순수 함수 모듈이다.

기준: `docs/013-domain-workspace-notebook/spec.md` "접속 호스트"·"토큰 Secret". 토큰 원문은 Secret에만 둔다.
이 모듈의 함수는 토큰을 로그에 남기지 않는다.
"""

import hashlib
import re
import secrets
from dataclasses import dataclass, field

# 호스트 앞 label: `w` + CR uid의 SHA-256 앞 16자. 이름·유저 ID를 넣지 않는다(인증서 공개 기록·DNS에 남는다).
_HOST_HASH_LENGTH = 16
# 토큰 Secret의 데이터 키. 렌더러(Secret·secretKeyRef)와 조회(`K8sSecretService.get_secret_token`)가 함께 쓴다.
TOKEN_SECRET_KEY = "token"
# `secrets.token_urlsafe(32)`의 결과 형식(256비트 → base64url 43자).
_TOKEN_BYTES = 32
_TOKEN_RE = re.compile(r"[A-Za-z0-9_-]{43}")
# Pod template annotation에 다는 토큰 해시 길이. 토큰이 바뀌었는지 가르는 데만 쓴다.
_TOKEN_HASH_LENGTH = 16


@dataclass(frozen=True)
class WorkspaceAccess:
    """렌더러에 넘기는 접속 정보. 토큰 `""`은 삭제 흐름 전용이다(kind·이름만 쓴다)."""

    host: str
    # repr에 원문이 찍히지 않게 한다(예외·디버그 출력). `asdict()`에는 나오므로 로그에 넘기지 않는다.
    token: str = field(default="", repr=False)


def _sha256_hex(value: str) -> str:
    """UTF-8 바이트의 SHA-256 16진수."""
    return hashlib.sha256(value.encode()).hexdigest()


def workspace_host(*, uid: str, domain: str) -> str:
    """CR uid로 만든 접속 호스트. 같은 uid면 늘 같고, 지우고 다시 만들면(uid가 바뀜) 달라진다."""
    return f"w{_sha256_hex(uid)[:_HOST_HASH_LENGTH]}.{domain}"


def workspace_url(*, host: str, scheme: str, port: int | None) -> str:
    """접속 URL `{scheme}://{host}[:{port}]/`. port가 None이면 scheme의 기본 포트다."""
    authority = host if port is None else f"{host}:{port}"
    return f"{scheme}://{authority}/"


def new_token() -> str:
    """새 노트북 토큰(암호학적 난수 256비트)."""
    return secrets.token_urlsafe(_TOKEN_BYTES)


def is_token(value: str) -> bool:
    """`new_token`이 만드는 형식이면 True. Secret에서 읽은 값을 쓸지 가른다."""
    return _TOKEN_RE.fullmatch(value) is not None


def token_hash(token: str) -> str:
    """토큰의 SHA-256 앞 16자. 256비트 난수라 원문을 알아낼 수 없다. 빈 토큰이면 빈 값."""
    return _sha256_hex(token)[:_TOKEN_HASH_LENGTH] if token else ""
