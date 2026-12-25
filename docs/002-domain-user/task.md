# TASK: domain-user

경로는 모두 `backend/` 기준이다. 병렬 단계도 작업 확인을 받으며 하나씩 진행한다. 테스트 케이스는 `plan.md` "테스트" 표를 따른다. 작업마다 끝나면 독립 리뷰를 거친 뒤 작업 확인을 받는다. T1과 T2는 둘 다 `uv add`로 `pyproject.toml`·`uv.lock`을 바꾸므로, 앞 작업을 커밋한 뒤 다음 작업의 `uv add`를 실행한다.

## 실행 흐름
1. (병렬) T1, T2
2. (순차) T3
3. (순차) T4
4. (병렬) T5, T6

## 작업
- [x] T1 [domain-user] user 모델과 입력 타입 — 선행: 없음
  - `uv add email-validator`
  - `models/user_models.py`: `normalize_email`, `validate_email_address`, `Email`, `Password`, `LoginEmail`, `LoginPassword`, `User`
  - 테스트: `tests/test_user_models.py`
- [x] T2 [domain-user] 비밀번호 해시와 에러 항목 — 선행: 없음
  - `uv add argon2-cffi`
  - `services/password_hashing.py`: `hash_password`, `verify_password`, `verify_dummy`
  - `ErrorEnum`에 `USER_EMAIL_DUPLICATED`, `USER_INVALID_CREDENTIALS` 추가
  - 테스트: `tests/test_password_hashing.py`
- [x] T3 [domain-user] user 저장소 + 저장소 통합 테스트 — 선행: T1
  - `repository/user_repository.py`: `new_id`, 내부 충돌 예외, `uniq_email` 인덱스, insert 충돌 변환, `find_by_email`, `find_by_id`
  - `tests/integration/conftest.py`: `users` 컬렉션 비우기와 인덱스 생성
  - 테스트: `tests/integration/test_user_repository.py`
- [x] T4 [domain-user] user 서비스 + 서비스 테스트 — 선행: T2, T3
  - `services/user_service.py`: `register`(ID 충돌 재시도), `authenticate`(더미 검증), `find_user`. 해시는 주입된 풀에서 돌린다
  - 테스트: `tests/test_user_service.py`
- [x] T5 [domain-user] 의존성 조립, lifespan, 모듈 문서 — 선행: T4
  - `core/dependencies.py`: `PASSWORD_HASH_CONCURRENCY`, `build_hash_executor`, `build_user_repository`, `get_user_repository`, `get_hash_executor`, `get_user_service`
  - `main.py` lifespan: 풀 생성·종료, `users` 인덱스
  - 테스트(기존 파일에 추가): `tests/test_dependencies.py`에 유저 체인 조립, `tests/integration/test_main.py`에 `users` 컬렉션 비우기와 `uniq_email`·`app.state.hash_executor` 확인
  - `backend/CLAUDE.md` "고유 모듈" 갱신
  - 루트 `README.md` 환경 변수 표: `PASSWORD_HASH_CONCURRENCY`
- [x] T6 [domain-user] 서비스 동시성 통합 테스트와 문서 — 선행: T4
  - 테스트: `tests/integration/test_user_service.py`(같은 이메일 동시 가입)
  - `docs/overview.md` 5장 `users` 행

## 변경: 2026-12-16 유저 저장소를 PostgreSQL로
경로는 모두 `backend/` 기준이다. 테스트 케이스는 `plan.md` 같은 날짜 변경 섹션의 "테스트" 표를 따른다. 작업 번호는 앞의 T1~T6에 이어 붙인다. 병렬 단계도 작업 확인을 받으며 하나씩 진행한다.

- **커밋 사이의 통합 테스트**: 커밋 전 확인 명령은 기본 `uv run pytest`(DB 없음)다. T9 커밋부터 T10 커밋 전까지는 앱을 띄우는 통합 테스트(`test_main`·`test_auth_api`·`test_job_api`)가 lifespan의 `users` 인덱스 생성(`ensure_indexes` 없음)에서 실패한다. 요청 전에 실패하므로 개발 DB에 쓰지 않는다. 그 밖의 통합 테스트는 각 커밋에서 통과해야 하고, T10이 끝나면 `uv run pytest -m integration` 전체가 통과해야 한다.
- 통합 테스트에는 로컬 MongoDB와 PostgreSQL 컨테이너가 모두 필요하다(`plan.md` "외부 의존성").
- 이슈 트래커는 설정되지 않아(`CLAUDE.md` 블록 주석 처리) 이슈를 만들지 않는다.

### 실행 흐름
1. (병렬) T7, T8
2. (순차) T9
3. (순차) T10
4. (순차) T11

### 작업
- [x] T7 [domain-user] PostgreSQL 기반: 엔진, 테이블 정의, Alembic과 첫 마이그레이션 — 선행: 없음
  - `uv add "sqlalchemy[asyncio]" alembic "psycopg[binary]"`
  - `core/db/postgres.py`, `models/db_tables.py`
  - `alembic.ini`, `migrations/env.py`, `migrations/script.py.mako`, `migrations/versions/0001_create_users.py`
  - `tests/integration/conftest.py`: `DATABASE_TEST_URL`, 같은 DB 방지, `pg_schema`(sync, 세션), `engine`(함수, `TRUNCATE users`)
  - 테스트: `tests/test_postgres.py`, `tests/integration/test_migrations.py`(`downgrade base` 왕복은 실패해도 `finally`에서 `upgrade head`로 되돌려 다른 테스트가 공유 스키마를 쓸 수 있게)
  - 직접 확인: 개발 DB에 `uv run alembic upgrade head`가 백엔드 폴더와 저장소 루트(`-c backend/alembic.ini`) 양쪽에서 된다
- [x] T8 [domain-user] 로그인 이메일 NUL 거절과 user 모델 docstring 정리 — 선행: 없음
  - `models/user_models.py`: `validate_no_nul`을 `LoginEmail`에, 모듈·`validate_utf8`·`User` docstring
  - 테스트: `tests/test_user_models.py`(NUL 거절, BSON 주석)
- [x] T9 [domain-user] user 저장소 PostgreSQL 전환 — 선행: T7
  - `repository/user_repository.py` 다시 쓰기
  - `tests/integration/conftest.py`: Mongo `db` fixture에서 `users` 부분 삭제(저장소의 Mongo 상수·`ensure_indexes`가 없어지므로 같은 커밋에서)
  - 테스트: `tests/test_user_repository.py`, `tests/integration/test_user_repository.py`(다시 쓰기), `tests/integration/test_user_service.py`(엔진으로, `uniq_email` 주석)
  - `tests/fakes.py` docstring
- [x] T10 [domain-user] 조립·lifespan 연결과 앱 통합 테스트 — 선행: T9
  - `core/dependencies.py`: `get_engine`, 유저 저장소 조립
  - `main.py` lifespan: 엔진 생성·연결 확인·`dispose`, `users` 인덱스 생성 삭제
  - `tests/integration/conftest.py`: `patch_app_databases`
  - 테스트: `tests/test_dependencies.py`, `tests/test_main.py`, `tests/integration/test_main.py`, `test_auth_api.py`(PostgreSQL 주석), `test_job_api.py`
  - 확인: `uv run pytest -m integration` 전체 통과
- [x] T11 [domain-user] 문서 갱신과 MongoDB 흔적 확인 — 선행: T10
  - `backend/CLAUDE.md`(테스트 예외, 고유 모듈), `pyproject.toml`(markers·주석), 루트 `README.md`(스택, 환경 변수, PostgreSQL 준비, 마이그레이션 순서, 통합 테스트 준비), `docs/overview.md` 5장 `users` 행
  - `core/clock.py` docstring
  - `git grep`으로 남은 MongoDB 흔적이 모두 job 쪽인지 확인
  - `docs/design-notes.md` 3장 항목과 "한눈에 보기"
  - `docs/roadmap.md` 2단계 `domain-user` 체크(PR에 함께 넣어 머지되면 맞는 상태가 되게)
