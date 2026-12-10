# TASK: domain-user

경로는 모두 `backend/` 기준이다. 병렬 단계도 작업 확인을 받으며 하나씩 진행한다. 테스트 케이스는 `plan.md` "테스트" 표를 따른다. 작업마다 끝나면 독립 리뷰를 거친 뒤 작업 확인을 받는다. T1과 T2는 둘 다 `uv add`로 `pyproject.toml`·`uv.lock`을 바꾸므로, 앞 작업을 커밋한 뒤 다음 작업의 `uv add`를 실행한다.

## 실행 흐름
1. (병렬) T1, T2
2. (순차) T3
3. (순차) T4
4. (병렬) T5, T6

## 작업
- [ ] T1 [domain-user] user 모델과 입력 타입 — 선행: 없음
  - `uv add email-validator`
  - `models/user_models.py`: `normalize_email`, `validate_email_address`, `Email`, `Password`, `LoginEmail`, `LoginPassword`, `User`
  - 테스트: `tests/test_user_models.py`
- [ ] T2 [domain-user] 비밀번호 해시와 에러 항목 — 선행: 없음
  - `uv add argon2-cffi`
  - `services/password_hashing.py`: `hash_password`, `verify_password`, `verify_dummy`
  - `ErrorEnum`에 `USER_EMAIL_DUPLICATED`, `USER_INVALID_CREDENTIALS` 추가
  - 테스트: `tests/test_password_hashing.py`
- [ ] T3 [domain-user] user 저장소 + 저장소 통합 테스트 — 선행: T1
  - `repository/user_repository.py`: `new_id`, 내부 충돌 예외, `uniq_email` 인덱스, insert 충돌 변환, `find_by_email`, `find_by_id`
  - `tests/integration/conftest.py`: `users` 컬렉션 비우기와 인덱스 생성
  - 테스트: `tests/integration/test_user_repository.py`
- [ ] T4 [domain-user] user 서비스 + 서비스 테스트 — 선행: T2, T3
  - `services/user_service.py`: `register`(ID 충돌 재시도), `authenticate`(더미 검증), `find_user`. 해시는 주입된 풀에서 돌린다
  - 테스트: `tests/test_user_service.py`
- [ ] T5 [domain-user] 의존성 조립, lifespan, 모듈 문서 — 선행: T4
  - `core/dependencies.py`: `PASSWORD_HASH_CONCURRENCY`, `build_hash_executor`, `build_user_repository`, `get_user_repository`, `get_hash_executor`, `get_user_service`
  - `main.py` lifespan: 풀 생성·종료, `users` 인덱스
  - 테스트(기존 파일에 추가): `tests/test_dependencies.py`에 유저 체인 조립, `tests/integration/test_main.py`에 `users` 컬렉션 비우기와 `uniq_email`·`app.state.hash_executor` 확인
  - `backend/CLAUDE.md` "고유 모듈" 갱신
  - 루트 `README.md` 환경 변수 표: `PASSWORD_HASH_CONCURRENCY`
- [ ] T6 [domain-user] 서비스 동시성 통합 테스트와 문서 — 선행: T4
  - 테스트: `tests/integration/test_user_service.py`(같은 이메일 동시 가입)
  - `docs/overview.md` 5장 `users` 행
