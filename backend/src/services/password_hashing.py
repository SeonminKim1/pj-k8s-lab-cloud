"""비밀번호 해시(argon2id).

솔트 때문에 결과가 입력만으로 정해지지는 않지만, DB·외부 의존이 없고 가짜로 바꿀 이유가 없어
클래스·주입 없이 직접 import한다. 해시 한 번에 수십 ms가 걸리므로 호출하는 쪽(서비스)이
이벤트 루프 밖의 스레드 풀에서 돌린다.
"""

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError

# argon2id, 라이브러리 기본 파라미터(m=64MiB, t=3, p=4).
_hasher = PasswordHasher()

# 이메일이 없을 때 검증 시간을 맞추는 더미 해시. 같은 파라미터로 불러올 때 한 번 만든다.
_DUMMY_HASH = _hasher.hash("dummy-password-for-timing")


def hash_password(password: str) -> str:
    """비밀번호를 argon2id 해시(PHC 문자열)로 바꾼다."""
    return _hasher.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    """비밀번호가 해시와 맞으면 True. 틀리거나 해시 형식이 깨졌으면 False."""
    try:
        return _hasher.verify(password_hash, password)
    # 틀린 비밀번호(VerifyMismatchError)와 디코딩 실패는 VerificationError 계열이다.
    # 형식이 깨진 해시(InvalidHashError), 비ASCII 해시(UnicodeEncodeError), 지원하지 않는
    # 파라미터(UnsupportedParametersError)는 모두 ValueError 계열이다.
    except (VerificationError, ValueError):
        return False


def verify_dummy(password: str) -> None:
    """더미 해시로 검증만 한다. 없는 이메일도 비밀번호 확인과 비슷한 시간이 걸리게 한다."""
    verify_password(_DUMMY_HASH, password)
