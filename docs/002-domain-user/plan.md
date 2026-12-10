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
