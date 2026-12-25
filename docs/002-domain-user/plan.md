# PLAN: domain-user

경로는 모두 `backend/` 기준이다.

## 변경 파일

### `src/schemas/`
- 없음. 이 기능에는 라우터가 없다.

### `src/models/`
- **`user_models.py`** (새 파일): user 도메인 모델과 입력 타입.
  - `normalize_email(value) → str`: 앞뒤 공백 제거 + 소문자화. 가입·로그인이 함께 쓰는 유일한 정규화 함수다.
  - `validate_email_address(value) → str`: `email_validator.validate_email(check_deliverability=False, allow_smtputf8=False, strict=True)`로 검증한다. 입력과 `normalized`가 모두 ASCII가 아니면 거절하고(IDN·전각 도메인은 `allow_smtputf8`로 막히지 않는다), `normalized`를 `normalize_email`로 바꿔 돌려준다. 실패하면 `ValueError`(`EmailNotValidError`가 `ValueError`의 하위 클래스).
  - 입력 타입(`Annotated`)
    - `Email`: `validate_email_address` 검증기. 전체 254자와 로컬 부분 64자(`strict=True`)는 `email-validator`가 확인한다.
    - `Password`: `StringConstraints(min_length=8, max_length=128)`.
    - `LoginEmail`(1~254자), `LoginPassword`(1~128자): 길이만 본다.
  - `User`: `users` 문서 모델. `model_config = ConfigDict(hide_input_in_errors=True)`로 검증 에러에 문서(해시 포함)가 찍히지 않게 한다.
    - `id: UserId`. `_id` 변환은 저장소에서만 한다.
    - `email: str`(최대 254자). DB에서 읽을 때 `email-validator`를 다시 돌리지 않는다. 규칙이 바뀌어도 기존 문서를 읽을 수 있게 하기 위해서다.
    - `password_hash: str = Field(repr=False)`.
    - `created_at: AwareDatetime`.

### `src/repository/`
- **`user_repository.py`** (새 파일): `UserRepository(db)`.
  - `new_id() → str`: `"u" + secrets.token_hex(6)`.
  - 내부 예외 `UserIdConflictError`, `UserEmailConflictError`를 이 모듈에 둔다(job과 같은 방식).
  - `ensure_indexes()`: `email` 유니크 인덱스 `uniq_email`.
  - `insert(user)`: `DuplicateKeyError`를 `keyPattern`(없으면 메시지의 인덱스 이름)으로 보고 두 내부 예외 중 하나로 바꾼다. `_id` 충돌은 `keyPattern`이 `{"_id": 1}`이다.
  - `find_by_email(email) → User | None`, `find_by_id(user_id) → User | None`.
  - 문서 ↔ 모델 변환 `_to_document`, `_from_document`(`_id` ↔ `id`).

### `src/services/`
- **`password_hashing.py`** (새 파일, 순수 함수). 솔트 때문에 결과가 입력만으로 정해지지는 않지만, DB·외부 의존이 없고 가짜로 바꿀 이유가 없어 클래스·주입 없이 직접 import한다.
  - 모듈 전역 `PasswordHasher()`(argon2id, 기본 파라미터)와, 불러올 때 한 번 만드는 더미 해시.
  - `hash_password`, `verify_password`, `verify_dummy`(SPEC 그대로).
    - `verify_password`는 `VerifyMismatchError`, `InvalidHashError`, `VerificationError`를 모두 False로 바꾼다.
- **`user_service.py`** (새 파일): `UserService(repository=..., clock=..., hash_executor=...)`. 인자가 3개라 키워드로 조립한다.
  - `hash_executor`는 `concurrent.futures.Executor`다. 해시·검증은 `loop.run_in_executor(self._hash_executor, ...)`로 돌린다.
  - `register(email, password) → User`: 해시 → 최대 3번 `new_id()` + `insert`. `UserEmailConflictError` → `USER_EMAIL_DUPLICATED`. 3번 모두 `UserIdConflictError`면 `RuntimeError`(전역 핸들러가 500).
  - `password_hashing`의 함수는 `from ... import`로 가져온다. 테스트가 `src.services.user_service.verify_dummy`를 바꿔 호출 여부를 확인할 수 있게 하기 위해서다.
  - `authenticate(email, password) → User`: `normalize_email` → `find_by_email` → 없으면 `verify_dummy` 후, 틀리면 바로 `USER_INVALID_CREDENTIALS`.
  - `find_user(user_id) → User | None`.

### `src/core/` / `src/main.py`
- **`core/exception/my_exception.py`**: `USER_EMAIL_DUPLICATED`(400, `user_email_duplicated`), `USER_INVALID_CREDENTIALS`(401, `user_invalid_credentials`).
- **`core/dependencies.py`**
  - `build_user_repository(db)`, `get_user_repository`.
  - 상수 `PASSWORD_HASH_CONCURRENCY = int(os.getenv("PASSWORD_HASH_CONCURRENCY", "4"))`와 `build_hash_executor() → ThreadPoolExecutor`(`max_workers`=이 값, `thread_name_prefix="password-hash"`). 풀 설정은 인프라이므로 순수 함수 모듈이 아니라 여기에 둔다.
  - `get_hash_executor(request)`: lifespan이 `app.state.hash_executor`에 둔 풀.
  - `get_user_service(repository, hash_executor)`: `SystemClock` 조립.
- **`main.py`** lifespan
  - 시작: Mongo 클라이언트와 함께 `build_hash_executor()`로 풀을 `try` 앞에서 만들고, `try` 안에서 `app.state.hash_executor`에 둔 뒤 `users` 인덱스를 만든다.
  - 종료: 같은 `finally`에서 풀을 `shutdown(wait=True)`로 닫는다. 인덱스 생성이 실패해도 풀이 닫힌다.

### 테스트
| 파일 | 확인하는 것 |
|---|---|
| `tests/test_user_models.py` | `Email`: 대문자 → 소문자, 표시 이름·`ü@example.com`·`a@bücher.de`·`a@xn--bcher-kva.de`·전각 도메인·`localhost` 도메인·255자·로컬 부분 65자 거절. `Password`: 7·129자 거절, 8·128자 통과. 로그인 타입은 형식이 틀린 이메일도 받음. `User` repr과 검증 에러 문자열에 해시가 없음 |
| `tests/test_password_hashing.py` | 해시가 원문과 다르고 `$argon2id$`로 시작, 맞으면 True, 틀리면 False, 깨진 해시면 False, `verify_dummy`가 예외 없이 끝남 |
| `tests/test_user_service.py` | 가짜 저장소·고정 시계·스레드 1개 풀로: 가입 정상(ID 형식, 해시 저장, `created_at`), 이메일 중복 → 400, ID 충돌 1번 후 성공, 3번 충돌 → `RuntimeError`, 로그인 정상, 대소문자 다른 이메일로 로그인 성공, 틀린 비밀번호·없는 이메일 → 같은 401(없는 이메일이면 `verify_dummy` 호출), `find_user` 있음·없음, 해시·검증이 주입된 풀에서만 도는지(기록하는 가짜 Executor) |
| `tests/test_dependencies.py` | 유저 저장소 → 서비스 조립(실제 시계, app.state의 풀), `build_hash_executor`의 스레드 수 추가 |
| `tests/integration/test_main.py` | lifespan 후 `uniq_email` 인덱스가 있고 `app.state.hash_executor`가 있음 |
| `tests/integration/test_user_repository.py` | 실제 MongoDB: 충돌 종류 구분(`_id`·`email`), `find_by_email`·`find_by_id` 왕복 변환 |
| `tests/integration/test_user_service.py` | 실제 MongoDB + 서비스: 같은 이메일(대소문자 섞어) 동시 가입 10개 중 1개만 성공, 나머지는 `USER_EMAIL_DUPLICATED` |

- `tests/integration/conftest.py`: `users` 컬렉션도 비우고 인덱스를 만든다.

### 문서
- `docs/overview.md` 5장 `users` 행: `_id`(유저 ID), email, password_hash, created_at / `email` 유니크.
- 루트 `README.md` backend 환경 변수 표: `PASSWORD_HASH_CONCURRENCY`.
- `backend/CLAUDE.md` "고유 모듈": `user_models.py`(이메일 정규화·입력 타입 단일 정의), `password_hashing.py`, `user_service.py`(해시는 전용 풀에서), `user_repository.py`(ID 생성·충돌 변환은 여기서만).

## 데이터 변경
| 항목 | 내용 |
|---|---|
| 컬렉션 | `users` 새로 생성 |
| 필드 | SPEC "user 문서" 표 |
| 인덱스 | `uniq_email`: `email` 유니크 |
| 기존 데이터 | 없음(새 컬렉션) |

## 외부 의존성
- 새 패키지: `argon2-cffi`(argon2id 해시), `email-validator`(이메일 형식). `uv add`로 추가한다.
- 외부 API 호출 없음.

## 리스크 / 확인할 것
- **DB의 해시는 신뢰한다**: 해시는 서버만 쓴다. 파라미터가 비정상적으로 큰 해시(예: 메모리 4TiB)는 검증이 끝나지 않으므로 파라미터 검사는 하지 않는다. 또한 argon2i·argon2d 해시도 접두사대로 검증된다.
- **테스트 시간**: argon2 기본 파라미터는 한 번에 수십 ms다. 서비스 테스트는 실제 해시를 쓰되 케이스 수가 적어 몇 초 안에 끝난다. 느려지면 테스트용 낮은 파라미터를 주입하는 방법을 그때 검토한다.
- **`email-validator`의 길이 확인**: 전체 254자는 기본으로, 로컬 부분 64자는 `strict=True`일 때만 지킨다(2.4.0에서 확인). 두 경계 모두 테스트한다.
- **풀 종료 순서**: lifespan 종료 때 처리 중인 해시가 끝날 때까지 기다린다(`wait=True`). 해시 하나는 수십 ms라 종료가 크게 늦어지지 않는다.
- **`TestClient(app)` 스모크 테스트**: lifespan을 돌리지 않으므로 풀과 MongoDB가 없어도 영향이 없다.

## 변경: 2026-12-16 유저 저장소를 PostgreSQL로
규칙과 서비스(`user_service.py`)는 그대로 두고 저장소, 조립, 테스트 준비만 바꾼다. 경로는 모두 `backend/` 기준이다.

### 변경 파일

#### `src/models/`
- **`db_tables.py`** (새 파일): `metadata = MetaData(naming_convention={"pk": "pk_%(table_name)s", "uq": "uq_%(table_name)s_%(column_0_name)s"})`와 `users` `Table`(SPEC "`users` 테이블"). `created_at`은 `postgresql.TIMESTAMP(timezone=True, precision=3)`이다(범용 `DateTime`에는 precision이 없다). PostgreSQL 테이블 정의는 이 파일에만 둔다.
- **`user_models.py`**
  - `validate_no_nul(value) → str`: NUL 문자가 있으면 `ValueError`. `LoginEmail`에만 붙인다.
  - docstring 정리: 모듈 docstring의 "`users` 문서", `validate_utf8`의 "BSON" → "DB 조회", `User`의 "`users` 컬렉션 문서"·"`_id` 변환" → "`users` 테이블의 행", "행 변환은 저장소에서만".

#### `src/repository/`
- **`user_repository.py`** (다시 씀): `UserRepository(engine: AsyncEngine)`.
  - 상수 `PK_CONSTRAINT_NAME = "pk_users"`, `EMAIL_CONSTRAINT_NAME = "uq_users_email"`. `COLLECTION_NAME`, `ensure_indexes`, `_to_document`·`_from_document`는 지운다.
  - `insert(user)`: `async with engine.begin()`에서 `insert(users).values(**user.model_dump())`. `IntegrityError`를 잡아 `error.orig`가 psycopg `UniqueViolation`이면 `diag.constraint_name`으로 두 내부 예외 중 하나로 바꾸고, 아니면 다시 올린다.
  - `find_by_email`, `find_by_id`: `engine.connect()`에서 `select(users).where(...)`. `_from_row(row)`가 `created_at`을 `astimezone(UTC)`로 바꿔 `User`를 만든다.
  - `new_id()`는 그대로다.

#### `src/core/` / `src/main.py`
- **`core/db/postgres.py`** (새 파일)
  - 환경 변수: `DATABASE_URL`(기본 `postgresql+psycopg://k8s_lab:k8s_lab@localhost:5432/k8s_lab`), `DATABASE_CONNECT_TIMEOUT_S`(기본 5), `DATABASE_STATEMENT_TIMEOUT_MS`(기본 5000).
  - `create_db_engine(url=DATABASE_URL) → AsyncEngine`: `pool_pre_ping=True`, `connect_args={"connect_timeout": ..., "options": "-c statement_timeout=..."}`. 테스트가 URL만 바꿔 같은 설정으로 만들 수 있게 URL을 인자로 받는다. 기본 인자는 정의 시점에 정해지므로, 테스트는 `postgres.DATABASE_URL`이 아니라 `main.create_db_engine`을 바꿔치운다.
  - `check_connection(engine) → None`: `SELECT 1`.
- **`core/dependencies.py`**
  - `get_engine(request) → AsyncEngine`: lifespan이 둔 `app.state.engine`.
  - `build_user_repository(engine)`, `get_user_repository(engine=Depends(get_engine))`로 바꾼다. `get_db`는 job이 계속 쓴다.
- **`main.py`** lifespan
  - 순서: JWT 설정 → 해시 풀 → Mongo 클라이언트 → 엔진 → `check_connection` → `yield`. 엔진은 Mongo `try` 안에서 만들고 자기 `try/finally`에서 `await engine.dispose()`한다. 연결 확인이 실패해도 엔진·클라이언트·풀이 모두 닫힌다.
  - `users` 인덱스 생성을 지운다. job 인덱스 생성은 그대로다.

#### 마이그레이션 (새 파일)
- **`alembic.ini`**: `script_location = %(here)s/migrations`(상대 경로는 실행 폴더 기준이라 루트·IDE에서 깨진다), `prepend_sys_path = %(here)s`(`package = false`라 `uv run alembic`이 `src`를 import하려면 필요하다). `sqlalchemy.url`과 로깅 섹션은 두지 않는다.
- **`migrations/env.py`**: URL은 `config.attributes.get("database_url")`, 없으면 `postgres.DATABASE_URL`. sync `create_engine(url, connect_args={"connect_timeout": ...})`로 직접 만든다. `statement_timeout`은 걸지 않는다(이후 큰 테이블 DDL이 5초를 넘을 수 있다). `target_metadata = db_tables.metadata`. online 모드만 지원한다. `fileConfig` 호출은 뺀다(로깅 섹션이 없고, 테스트에서 부를 때 앱 로거를 끄지 않게).
- **`migrations/script.py.mako`**: Alembic 기본 템플릿.
- **`migrations/versions/0001_create_users.py`**: `op.create_table("users", ...)`에 컬럼, `pk_users`, `uq_users_email`를 직접 적는다(`db_tables` import 금지). `downgrade`는 `op.drop_table("users")`.

#### 테스트
| 파일 | 확인하는 것 |
|---|---|
| `tests/test_user_models.py` | `LoginEmail`이 NUL이 든 값을 거절한다. 가입 `Email`도 거절한다(email-validator) |
| `tests/test_user_repository.py` | `new_id` 형식(가짜 엔진, DB에 붙지 않음) |
| `tests/test_postgres.py` (새 파일) | `postgres.create_async_engine`을 monkeypatch해 `pool_pre_ping`과 두 타임아웃이 넘어가는지 확인한다(`connect_args`는 엔진의 공개 속성으로 남지 않는다) |
| `tests/test_dependencies.py` | `app.state.engine` → 유저 저장소 → 서비스 조립 |
| `tests/test_main.py` | `check_connection`이 실패하면 기동이 실패하고 엔진 `dispose`, Mongo `close`, 풀 `shutdown`이 모두 불린다. 기존 JWT 키 없음 테스트에 엔진도 만들지 않음을 더한다 |
| `tests/integration/conftest.py` | `DATABASE_TEST_URL`(기본 `postgresql+psycopg://k8s_lab:k8s_lab@localhost:5432/k8s_lab_test`). `DATABASE_URL`과 같은 DB면 실패한다(스키마를 지우므로). 세션 fixture `pg_schema`(sync): 테스트 DB가 없으면 만들고(`make_url(url).set(database="postgres")`에 AUTOCOMMIT 연결), `public` 스키마를 지웠다 다시 만든 뒤 `alembic upgrade head`(`Config`는 `alembic.ini`의 절대 경로, URL은 `attributes`로). 함수 fixture `engine`: 테스트 URL로 `create_db_engine`, `TRUNCATE users`, 끝나면 `dispose`. Mongo `db` fixture에서 `users` 부분을 지운다. 앱을 띄우는 테스트가 함께 쓰는 `patch_app_databases(monkeypatch)`: Mongo 클라이언트·DB 이름과 `create_db_engine`의 URL을 테스트용으로 바꾼다 |
| `tests/integration/test_migrations.py` (새 파일) | `upgrade head` 후 `compare_metadata` 차이 없음, `downgrade base` → `upgrade head` 왕복 |
| `tests/integration/test_user_repository.py` | 저장한 행의 값, 왕복 변환(`created_at`이 UTC), ID 충돌 → `UserIdConflictError`, 이메일 충돌 → `UserEmailConflictError`(두 제약 이름을 실제 충돌로 확인), 둘 다 겹칠 때 어느 예외인지 고정, 연결 `TimeZone`이 UTC가 아니어도 UTC로 읽힘(`options="-c TimeZone=Asia/Seoul"`로 만든 별도 엔진을 주입. 세션 `SET`은 풀을 통해 다른 테스트로 샌다), `SHOW statement_timeout`이 설정값 |
| `tests/integration/test_user_service.py` | 같은 이메일 동시 가입 10개 중 1개만 성공(엔진으로) |
| `tests/integration/test_main.py` | lifespan 후 HTTP로 가입 → 로그인이 된다(테스트 루프에서 `app.state.engine`을 직접 쓰지 않는다: 연결이 lifespan 루프에 묶여 있다). 종료 후 해시 풀이 닫히고 엔진 `dispose`가 불린다(spy). `users` 인덱스 확인은 지운다 |
| `tests/integration/test_auth_api.py`, `test_job_api.py` | `patch_app_databases`를 쓰도록 바꾼다(가입은 PostgreSQL, job은 MongoDB) |

#### 유저 쪽 MongoDB 흔적 정리 (위 표에 없는 것)
`git grep`으로 찾은 것 중 위에서 다루지 않는 파일이다. job이 쓰는 MongoDB 코드(`core/db/mongodb.py`, `get_db`, `MONGODB_*`, `pymongo`)는 남긴다(`api-workspace`에서 없앤다).

| 파일 | 고칠 것 |
|---|---|
| `src/core/clock.py` | `truncate_to_millis` docstring "MongoDB 정밀도" → "저장 정밀도(밀리초, `CLAUDE.md` \"시각\")" |
| `tests/fakes.py` | `FakeUserRepository` docstring "`_id`·email 유니크" → "ID·email 유니크" |
| `tests/test_user_models.py` | 서로게이트 테스트 주석의 "BSON 인코딩" → "DB 조회" |
| `tests/integration/test_auth_api.py` | "실제 MongoDB·argon2·JWT" 주석 → "실제 PostgreSQL" |
| `tests/integration/test_user_service.py` | "`uniq_email` 인덱스" 주석 → "`uq_users_email` 제약" |

- 마지막 작업에서 `git grep -nE "[Mm]ongo|_id\b|uniq_email|컬렉션|BSON|ensure_indexes"`를 다시 돌려, 남은 것이 모두 job 쪽인지 확인한다.

#### 문서
- `backend/CLAUDE.md`: 테스트 예외(실제 DB에 PostgreSQL 포함), 고유 모듈(`core/db/postgres.py`, `models/db_tables.py`, `migrations/`, `user_models.py`·`user_repository.py`·`dependencies.py` 설명).
- `pyproject.toml`: `markers`·`addopts` 주석의 "실제 MongoDB" → "실제 DB(MongoDB·PostgreSQL)".
- 루트 `README.md`: 스택 줄에 PostgreSQL, 환경 변수 3개, PostgreSQL 컨테이너 실행과 `alembic upgrade head`(API 기동 전), 통합 테스트 준비(`DATABASE_TEST_URL`).
- `docs/overview.md` 5장 `users` 행: 제약 이름.
- `docs/design-notes.md` 3장에 항목 추가, "한눈에 보기" 한 줄.
- `docs/roadmap.md`: 2단계 `domain-user` 체크(PR 머지 후).

### 데이터 변경
| 항목 | 내용 |
|---|---|
| 테이블 | PostgreSQL `users` 새로 생성(마이그레이션 `0001`) |
| 컬럼 | SPEC "`users` 테이블" 표 |
| 제약 | `pk_users`(id), `uq_users_email`(email) |
| 기존 데이터 | 옮기지 않는다. 로컬 MongoDB의 `users` 컬렉션은 더는 쓰지 않는다(지우는 것은 개발자 몫) |

### 외부 의존성
- 새 패키지: `sqlalchemy[asyncio]`, `alembic`, `psycopg[binary]`. `uv add`로 추가한다.
- 로컬 PostgreSQL: `docker run -d --name k8s-lab-postgres -e POSTGRES_USER=k8s_lab -e POSTGRES_PASSWORD=k8s_lab -e POSTGRES_DB=k8s_lab -p 127.0.0.1:5432:5432 postgres:17`.

### 리스크 / 확인할 것
- **ID·이메일이 함께 겹칠 때 보고되는 제약**: PostgreSQL은 인덱스를 정해진 순서로 검사해 먼저 걸린 것만 알린다. 어느 쪽이어도 결과는 맞으므로(SPEC), 통합 테스트로 실제 순서를 고정해 둔다.
- **이벤트 루프와 엔진**: async 엔진의 연결은 만든 이벤트 루프에 묶인다. 테스트는 함수마다 엔진을 새로 만든다. `TestClient`는 lifespan을 자기 루프에서 돌리므로 lifespan 안에서 만든 엔진만 쓴다.
- **`statement_timeout`을 `options`로 넣기**: psycopg 3가 `options`를 libpq conninfo에 그대로 넣는 것은 리뷰에서 확인했다. 실제 적용은 저장소 통합 테스트의 `SHOW statement_timeout`으로 확인한다.
- **`compare_metadata`의 한계**: 기본 키 이름의 차이는 잡지 못한다. 제약 이름은 저장소 통합 테스트의 실제 충돌로 확인한다.
- **기본 `uv run pytest`**: DB에 붙지 않는다. PostgreSQL이 없어도 통과해야 한다.
