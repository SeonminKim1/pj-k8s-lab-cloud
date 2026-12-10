import time

from src.services.password_hashing import hash_password, verify_dummy, verify_password


# 해시는 원문과 다르고 argon2id PHC 문자열이다. 같은 비밀번호도 솔트 때문에 매번 다르다.
def test_hash_password_format() -> None:
    password_hash = hash_password("correct-horse")
    assert password_hash != "correct-horse"
    assert password_hash.startswith("$argon2id$")
    assert hash_password("correct-horse") != password_hash


# 맞는 비밀번호는 True, 틀린 비밀번호는 False.
def test_verify_password() -> None:
    password_hash = hash_password("correct-horse")
    assert verify_password(password_hash, "correct-horse") is True
    assert verify_password(password_hash, "wrong-horse") is False


# 깨진 해시는 예외 대신 False(로그인 실패로 다룬다).
def test_verify_password_broken_hash() -> None:
    assert verify_password("not-a-hash", "correct-horse") is False
    assert verify_password("$argon2id$broken", "correct-horse") is False
    # 비ASCII 문자가 든 해시는 라이브러리가 UnicodeEncodeError를 던진다.
    assert verify_password("$argon2id$v=19$m=65536,t=3,p=4$한글", "pw") is False


# 더미 검증은 예외 없이 끝나고, 실제 검증과 비슷한 시간이 걸린다.
def test_verify_dummy_takes_similar_time() -> None:
    password_hash = hash_password("correct-horse")

    start = time.perf_counter()
    verify_password(password_hash, "wrong-horse")
    real = time.perf_counter() - start

    start = time.perf_counter()
    verify_dummy("wrong-horse")
    dummy = time.perf_counter() - start

    # 같은 파라미터라 거의 같지만, 환경 잡음을 감안해 넉넉하게 비교한다.
    assert dummy > real / 3
