# backend/CLAUDE.md
`backend/`(API + operator)에만 해당하는 내용을 둔다. 프로젝트 개요·서비스 요구사항은 루트 `CLAUDE.md`, 어느 FastAPI 프로젝트에도 맞는 규칙(레이어, 의존성 주입, 에러 처리, 테스트 등)은 아래 스택 파일에 있다.

스택 규칙: @../.claude/stacks/fastapi.md

- 스택 파일의 경로·명령은 이 폴더 기준이다(`src/` = `backend/src/`, 확인 명령은 `backend/`에서 실행).
- 기능 문서는 루트 `docs/NNN-<feature-name>/`에 둔다(`backend/docs/`를 만들지 않는다).
- **테스트 예외**: DB 제약으로 지키는 동시성 규칙(개수 제한, 이름 중복 등)은 실제 DB(job은 MongoDB, 유저는 PostgreSQL)에 붙는 통합 테스트로 확인한다. `@pytest.mark.integration`을 달고 기본 `uv run pytest`에서는 제외한다.

## 고유 모듈
(경로 + 역할 한 줄 + 함께 고쳐야 하는 곳. 기능을 구현하며 채운다)
- `src/core/db/mongodb.py`: MongoDB 클라이언트·DB (`MONGODB_URL`, `MONGODB_DB_NAME`, `MONGODB_TIMEOUT_MS`). job만 쓴다(`api-workspace`에서 없앤다)
- `src/core/db/postgres.py`: PostgreSQL 엔진(`DATABASE_URL`, `DATABASE_CONNECT_TIMEOUT_S`, `DATABASE_STATEMENT_TIMEOUT_MS`). 앱(async)과 Alembic(sync)이 같은 접속 정보를 쓴다. 테스트는 `create_db_engine(url)`로 URL만 바꾼다(기본 인자는 정의 시점에 정해진다)
- `src/models/db_tables.py`: PostgreSQL 테이블 정의(SQLAlchemy Core)와 `metadata`(제약·인덱스 이름 규칙). 테이블은 모두 여기에 둔다. 마이그레이션 파일은 이 모듈을 import하지 않는다
- `alembic.ini`, `migrations/`: 스키마 변경은 마이그레이션으로만. API 기동과 따로 `uv run alembic upgrade head`로 실행한다. 새 리비전은 `--rev-id 0002`처럼 번호를 직접 준다. 컬럼·제약을 바꾸면 `db_tables.py`와 새 리비전을 함께 고친다(`tests/integration/test_migrations.py`가 차이를 잡는다)
- `src/core/dependencies.py`: 실제 객체 조립(DB → 저장소 → 서비스). MongoDB는 `app.state.db`(job), PostgreSQL 엔진은 `app.state.engine`(유저)에 `main.py` lifespan이 둔다. lifespan은 엔진의 연결만 확인하고 스키마는 만들지 않는다. 해시 풀(`build_hash_executor`, `PASSWORD_HASH_CONCURRENCY`)도 lifespan이 만들어 `app.state.hash_executor`에 두고 종료 때 닫는다
  - 현재 유저 의존성 `CurrentUser`(`get_current_user`)도 여기 있다. 보호된 라우터는 `user: CurrentUser`로 받는다
  - **레이어 규칙의 예외**: 라우터는 `CurrentUser`(`models.User`)를 받되 읽거나 반환하지 않고 서비스에 그대로 넘긴다
- `src/core/auth_settings.py`: JWT 설정(`JWT_SECRET_KEY`, `JWT_EXPIRE_MINUTES`). lifespan 맨 앞에서 읽어 `app.state.auth_settings`에 둔다. 잘못되면 기동 실패
- `src/core/exception/validation.py`: 요청 검증 에러(422) → 필드별 `ErrorEnum`(400) 표. 새 필드에 전용 코드가 필요하면 `VALIDATION_FIELD_ERRORS`에 추가한다. 엔드포인트와 상관없이 필드 이름으로만 찾으므로 다른 의미의 필드에 `email`·`password`를 쓰지 않는다. `name`은 `job_invalid_name`이다(다른 리소스에 이름 필드가 생기면 표를 다시 본다)
- `src/core/openapi.py`: OpenAPI에서 422를 지운다(`main.py`가 `app.openapi`에 연결)
- `src/schemas/error_response.py`: 에러 응답 문서(`ERROR_400`·`ERROR_401`·`ERROR_404`·`ERROR_500`)와 500 본문 상수. job 라우터는 401·500만 라우터 수준에 두고, 400은 입력을 검증하는 엔드포인트에, 404는 상세·삭제에만 붙인다. `ERROR_404`의 example은 job이다(다른 리소스가 404를 내면 나눈다)
- `src/schemas/common_response.py`: 응답 시각 타입 `ResponseDatetime`(UTC·밀리초·`Z`). 응답의 시각 필드는 이 타입을 쓴다
- `src/core/clock.py`: 현재 시각(`Clock`). 서비스에 생성자로 주입한다. 밀리초 맞춤은 `truncate_to_millis`에서만 한다
- `src/models/k8s_names.py`: 유저 ID·job 이름·이미지 참조 형식 규칙의 유일한 정의. 요청 스키마도 `UserId`·`JobName`으로 검증해야 한다
- `src/models/job_models.py`: job 문서, 템플릿 입력, 크기 프리셋(`SIZE_PRESETS`), `MAX_JOBS_PER_USER`
  - 타입을 추가하면 `JobType`, 템플릿 모델, `services/job_templates.py`의 생성 함수를 함께 늘린다
- `src/services/job_templates.py`: 템플릿 → 매니페스트(순수 함수). 서버 고정 이미지 `NOTEBOOK_IMAGE`, operator 라벨 상수
- `src/services/job_service.py`: job 생성(슬롯 순회)·목록·상세·삭제 규칙. 상세(`get_job`)·삭제(`delete_job`)는 `User`를 받고, 없음 이유를 구분하지 않고 `JOB_NOT_FOUND` 하나다. `create`는 API용(요청 → 템플릿 입력, 결과 → `JobResponse`)이고 지금은 `type`을 보지 않는다. 타입을 추가하면 여기서 나눈다
- `src/schemas/job_request.py`: 목록 쿼리 타입 `ListJobsStatusQuery`(라우터가 `models/`를 직접 참조하지 않게 여기서 연다), 상세 경로 타입 `JobIdPath`(길이·패턴 제약 금지: 걸면 400이 나 "잘못된 ID도 404"가 깨진다). 필드 선언 순서(`name` → `type` → `size`)가 검증 에러 우선순위다. `type`은 유니언이 아니라 `Literal[JobType.NOTEBOOK]`이다(유니언은 에러 `loc`에 타입 이름이 끼어 필드별 코드가 깨진다). 타입을 추가하면 `core/exception/validation.py`의 매핑도 함께 고친다
- `src/schemas/job_response.py`: job 응답(`JobResponse`). 목록·상세도 이 모양을 기본으로 쓴다. 내부 필드(`resources`·`slot`·`namespace`·`owner_id`)는 담지 않는다
  - 목록 `JobListResponse`는 페이지 없이 `items`만 둔다. 페이지네이션이 필요해지면 필드를 더한다(객체로 감싼 이유)
- `src/repository/job_repository.py`: `jobs` 접근. ObjectId 변환·새 ID 생성은 여기서만. job ID 형식 검사도 `_to_object_id`에서만 한다(소문자 16진수 24자, `fullmatch`. `ObjectId.is_valid`는 대문자도 받아 쓰지 않는다). ID를 받는 조회·변경은 모두 이 함수를 거친다. 부분 유니크 인덱스(`uniq_owner_slot`, `uniq_owner_name`) 충돌을 내부 예외로 바꾼다. 삭제 안 된 job 조회는 조건에 `is_deleted: false`(`_NOT_DELETED`)를 그대로 넣어야 부분 인덱스를 탄다(`$ne`·생략 금지, 삭제 문서는 계속 쌓인다). `resources`는 라벨 키에 점이 있어 통째로만 읽고 쓴다(경로 조회·부분 수정 금지)
- `src/services/k8s_service.py`: Kubernetes 래퍼. operator만 쓴다
- `src/models/user_models.py`: `User`(`users` 행), 가입·로그인 입력 타입(`Email`·`Password`·`LoginEmail`·`LoginPassword`). 이메일 검증·정규화(공백 제거·소문자)의 유일한 정의다. 요청 스키마도 이 타입으로 검증해야 한다. 로그인 이메일은 NUL 문자를 거절한다(PostgreSQL 조회가 500이 된다). DB 조회에 새 자유 문자열 입력을 쓰면 같은 검사를 붙인다
- `src/services/password_hashing.py`: argon2id 해시·검증·더미 검증(순수 함수). 이벤트 루프에서 직접 부르지 않고 해시 풀에서 돌린다
- `src/services/user_service.py`: 가입(ID 충돌 재시도)·로그인 확인(없는 이메일도 같은 401·비슷한 시간)·조회 규칙
- `src/services/token_service.py`: access token 발급·검증. PyJWT는 여기서만 쓴다. 만료는 주입한 `Clock`으로 비교한다(PyJWT의 시스템 시각 검증은 끈다)
- `src/services/auth_service.py`: 가입·로그인·현재 유저 확인. 토큰 없음·무효·없는 유저는 모두 `AUTH_INVALID_TOKEN`
- `src/repository/user_repository.py`: PostgreSQL `users` 접근(Core, 메서드마다 트랜잭션 하나). 유저 ID 생성(`u` + 16진수 12자)·행 변환(읽을 때 UTC)은 여기서만 한다. 유니크 위반을 제약 이름(`pk_users`·`uq_users_email`, `IntegrityError.orig.diag.constraint_name`)으로 내부 예외로 바꾼다. 제약 이름을 바꾸면 여기와 마이그레이션을 함께 고친다
- `tests/integration/conftest.py`: 앱을 띄우는 통합 테스트는 `app_databases` fixture를 요청한다(없으면 lifespan이 개발 DB에 붙는다). PostgreSQL 테스트 DB는 세션마다 스키마를 비우고 `alembic upgrade head`, 테스트마다 `TRUNCATE`
