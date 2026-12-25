# IMPLEMENT: domain-user

## 진행 기록
- ▶ 1단계 (병렬) T1, T2 시작 — 다른 작업이 기대는 모델·입력 타입과 해시 함수를 먼저 만든다. 하나씩 진행한다.
- ✔ T1 완료 — `models/user_models.py`, `tests/test_user_models.py`, `email-validator` 추가. 테스트 91개 통과.
  - 독립 리뷰: 고칠 것 없음. 앞뒤 공백 정책을 묻는 제안에 사용자가 "서버와 화면 둘 다 정리"로 결정. `normalize_email`과 가입 검증에서 공백을 지운다.

- ✔ T2 완료 — `services/password_hashing.py`, `ErrorEnum` 2개, `tests/test_password_hashing.py`, `argon2-cffi` 추가. 테스트 96개 통과.
  - 독립 리뷰 반영: 비ASCII 해시에서 `UnicodeEncodeError`가 올라와 500이 나던 것을 `ValueError` 계열까지 잡아 False로. "DB의 해시는 신뢰한다"를 plan 리스크에 추가.
- ■ 1단계 완료 — 다음: 2단계 T3 (user 저장소)
- ▶ 2단계 (순차) T3 시작 — 서비스가 기댈 저장소와 충돌 구분을 실제 MongoDB로 확인한다.
- ✔ T3 완료 — `repository/user_repository.py`, `tests/integration/conftest.py`(users), `tests/integration/test_user_repository.py`, `tests/test_user_repository.py`. 기본 97개, 통합 18개 통과.
  - 독립 리뷰: 고칠 것 없음. DB가 필요 없는 `new_id` 테스트를 단위 테스트로 옮김. plan에 없던 파일 `tests/test_user_repository.py` 추가.
- ▶ 3단계 (순차) T4 시작 — 모델·해시·저장소를 묶어 가입·로그인·조회 규칙을 완성한다.
- ✔ T4 완료 — `services/user_service.py`, `tests/test_user_service.py`. 테스트 107개 통과.
  - Python 3.11이라 제네릭 함수 문법 대신 `TypeVar`·`TypeVarTuple`을 쓴다.
  - 독립 리뷰: 고칠 것 없음. ID·이메일 동시 충돌 → 재시도 후 이메일 중복 테스트 추가, `_run_hash`의 인자 타입을 `TypeVarTuple`로 검사, 테스트 풀의 `cancel_futures` 전달.
- ■ 3단계 완료 — 다음: 4단계 T5, T6
- ▶ 4단계 (병렬) T5, T6 시작 — 하나씩 진행한다.
- ✔ T5 완료 — `core/dependencies.py`, `main.py` lifespan, `tests/test_dependencies.py`, `tests/integration/test_main.py`, `backend/CLAUDE.md` 고유 모듈, README 환경 변수. 기본 109개, 통합 18개 통과.
  - 독립 리뷰: 고칠 것 없음. 풀을 클라이언트보다 먼저 만들도록 순서 변경, README의 메모리 설명을 "해시 한 번에 64MiB, 워커 프로세스마다 따로"로, CLAUDE.md 해시 풀 설명을 `dependencies.py` 항목에 합침.
- ✔ T6 완료 — `tests/integration/test_user_service.py`, `docs/overview.md` `users` 행. 기본 109개, 통합 19개 통과(5회 연속).
  - 독립 리뷰: 요청 수를 `_CONCURRENT` 상수로 맞춤, overview 행을 다른 행 형식으로 줄임. 리뷰어 실측: 해시가 풀에서 병렬로 끝난 뒤 10개 insert가 5~12ms 안에 몰리고 `uniq_email` 충돌이 매번 9회. ID·이메일 충돌을 섞어도 spec "동시 요청" 표와 일치.
- ■ 4단계 완료 — 모든 작업 완료.
- 코드 리뷰(`/code-review`) 반영
  - 짝 없는 서로게이트(JSON `"\ud800"`)가 든 비밀번호·로그인 이메일이 해시·BSON 인코딩에서 500을 내던 것을, 입력 타입의 `validate_utf8`로 거절해 형식 오류(400)로 바꿈. T2 리뷰는 "입력 단계에서 거절된다"고 봤지만 실제로는 통과했다.
  - lifespan: 클라이언트 생성이 실패해도 해시 풀이 닫히도록 `try`를 중첩하고 회귀 테스트(`tests/test_main.py`) 추가. 풀 종료는 막히는 호출이라 `asyncio.to_thread`로 이벤트 루프 밖에서 기다린다.

## spec과 달라진 점
- T1: 이메일 앞뒤 공백을 서버에서도 지운다(`normalize_email`, 가입 검증 전). spec·plan 반영.
- 코드 리뷰: 비밀번호·로그인 입력에서 UTF-8로 인코딩할 수 없는 문자를 거절한다. spec "입력 형식"·에러 케이스 반영.

## 완료 체크리스트
- [x] `uv run ruff check .`, `uv run ruff format .` 통과
- [x] 레이어 규칙·에러 표현(`ErrorEnum`) 준수: models → repository → services, 서비스는 내부 예외만 다룸
- [x] spec의 정상·에러 케이스를 서비스·통합 테스트로 확인(라우터가 없어 `/docs`·`/redoc` 확인 대상과 README API 표 갱신 없음)
- [x] `uv run pytest`(114개), `uv run pytest -m integration`(19개) 통과
- [x] README 환경 변수 표, `backend/CLAUDE.md` 고유 모듈, `docs/overview.md` 갱신
- [x] task.md 체크리스트 모두 완료

## 메모
- 충돌 구분의 대비책(keyPattern이 없을 때 메시지 문자열 매칭)은 이메일 값이 메시지에 찍혀 이론상 오판할 수 있다. MongoDB 4.2+는 항상 keyPattern을 주고 가입 이메일 검증이 콜론·공백을 거절해 실제 위험은 없다. 바꾼다면 job 저장소와 함께 ` dup key:` 앞부분만 보게 한다.

## 변경: 2026-12-16 유저 저장소를 PostgreSQL로

### 진행 기록
- 브랜치: 옛 `feature/domain-user`가 남아 있어 `feature/domain-user-postgres`를 `origin/main`에서 새로 만들었다(사용자 결정).
- ▶ 1단계 (병렬) T7, T8 시작 — PostgreSQL 기반(엔진·테이블·마이그레이션)을 먼저 만들고 모델 정리를 잇는다. 하나씩 진행한다.
- ✔ T7 완료 — `core/db/postgres.py`, `models/db_tables.py`, `alembic.ini`, `migrations/`(env, 템플릿, `0001_create_users`), 통합 `conftest.py` PostgreSQL fixture, `tests/test_postgres.py`, `tests/integration/test_migrations.py`, 패키지 3개. 기본 334개, 마이그레이션·job 통합 13개 통과. `alembic upgrade head`가 `backend/`와 저장소 루트 양쪽에서 된다.
  - 변이 확인: 스키마 비교가 VARCHAR 길이, TIMESTAMP 정밀도(3 → 6), 유니크 제약 유무·이름 차이를 잡는다. 범용 `DateTime`과 `TIMESTAMP(3)`의 차이는 잡지 못한다(정의에서 `TIMESTAMP(3)`을 직접 쓰는 이유).
  - 독립 리뷰: 고칠 것 없음. 리뷰어 실측: 앱 연결 `statement_timeout` 5s(`pg_sleep(6)`이 `QueryCanceled`), 마이그레이션 연결은 0, 닿지 않는 주소에 연결 시간 제한 2초. 반영: 이름 규칙을 `ix`·`uq`·`ck`·`fk`·`pk` 전체로(넘기면 기본 `ix`가 사라져 `index=True`가 깨진다), 리비전 템플릿을 프로젝트 스타일로 맞추고 번호를 `--rev-id`로 주는 규칙과 `file_template`을 `alembic.ini`에 둠.
- ✔ T8 완료 — `models/user_models.py`(`validate_no_nul`을 `LoginEmail`에, docstring의 컬렉션·문서·`_id`·BSON 표현 정리), `tests/test_user_models.py`, `tests/test_auth_router.py`(가입·로그인 NUL 이메일 → `user_invalid_email` 400). 기본 340개 통과.
  - 실측: NUL이 든 이메일로 조회하면 PostgreSQL이 `DataError`를 낸다. 변이 확인: 검증기를 빼면 테스트 4개가 실패한다.
  - 독립 리뷰: 고칠 것 없음. 사용자 입력이 조회에 닿는 경로는 로그인 이메일뿐이다(JWT `sub`은 `is_user_id`가 먼저 거절). 반영: 가입 경로 라우터 테스트 추가, 주석 문장 정리.
- ■ 1단계 완료 — 다음: 2단계 T9 (user 저장소 PostgreSQL 전환)
- ▶ 2단계 (순차) T9 시작 — 저장소를 PostgreSQL로 다시 쓰고 저장소·서비스 통합 테스트로 확인한다.
- ✔ T9 완료 — `repository/user_repository.py`(Core, 제약 이름으로 충돌 구분, 읽을 때 UTC), `tests/test_user_repository.py`, `tests/integration/test_user_repository.py`, `tests/integration/test_user_service.py`, 통합 `conftest.py`(Mongo `users` 정리), `tests/fakes.py`. 기본 342개, 저장소·서비스·마이그레이션·job 통합 24개 통과. 앱 통합 테스트 3개는 계획대로 T10 전까지 lifespan의 `ensure_indexes`에서 요청 전에 실패한다.
  - ID·이메일이 함께 겹치면 PostgreSQL은 `pk_users` 위반을 알린다(테스트로 고정).
  - 변이 확인: 두 제약 이름을 틀리게, UTC 변환 제거, `begin()` 대신 `connect()`(리뷰어), 모르는 제약을 이메일 충돌로 바꾸기가 모두 테스트에 걸린다.
  - 독립 리뷰: 고칠 것 없음. 리뷰어 실측: 동시 가입에서 insert 최대 10개가 겹치고 진 9개가 모두 `uq_users_email` 위반으로 끝난다. 반영: 늘 통과하던 롤백 테스트 삭제, 효과 없던 풀 데우기 삭제(기본 `pool_size` 5라 남지 않는다), 다시 올리는 분기 단위 테스트 추가, 테스트의 `create_async_engine`을 직접 import.
- ■ 2단계 완료 — 다음: 3단계 T10 (조립·lifespan 연결과 앱 통합 테스트)
- ▶ 3단계 (순차) T10 시작 — 엔진을 lifespan·조립에 연결하고 앱을 띄우는 통합 테스트를 두 DB로 옮긴다.
- ✔ T10 완료 — `core/dependencies.py`(`get_engine`, 유저 저장소를 엔진으로), `main.py` lifespan(엔진 생성·연결 확인·`dispose`, `users` 인덱스 생성 삭제), 통합 `conftest.py`의 `app_databases` fixture, `tests/test_main.py`, `tests/test_dependencies.py`, 통합 `test_main.py`·`test_auth_api.py`·`test_job_api.py`. 기본 343개, 통합 29개 전체 통과. 테스트 후 개발 DB `users` 0건.
  - lifespan 순서: JWT 설정 → 해시 풀 → MongoDB(job 인덱스) → PostgreSQL(연결 확인). 닫는 순서는 반대다. 둘 다 죽어 있으면 Mongo 에러만 보이지만 job이 아직 Mongo를 쓰므로 그대로 둔다.
  - 변이 확인: `dispose` 제거, 연결 확인 제거가 테스트에 걸린다.
  - 독립 리뷰: 고칠 것 없음. 리뷰어 실측: 개발 DB로 uvicorn을 띄워 가입 201, 중복 400, 대문자 이메일 로그인 200, `/users/me` 200, 틀린 비밀번호 401(만든 행은 지움). PostgreSQL 연결 거부면 1초 안에, 응답 없는 주소면 약 6초 뒤 기동 실패하고 로그에 자격 정보가 없다. 반영: dispose 검증을 종료 전 풀을 잡아 두고 보도록 고침(dispose는 새 풀로 바꿔 끼운다), 헬퍼를 `db`·`engine`을 함께 요청하는 fixture로 바꿈, 쓰지 않는 가짜 메서드 삭제.
- ■ 3단계 완료 — 다음: 4단계 T11 (문서 갱신과 MongoDB 흔적 확인)
- ▶ 4단계 (순차) T11 시작 — 문서를 현재 상태로 맞추고 남은 MongoDB 흔적이 모두 job 쪽인지 확인한다.
- ✔ T11 완료 — `backend/CLAUDE.md`(테스트 예외, 고유 모듈: `postgres.py`·`db_tables.py`·마이그레이션·통합 conftest, 유저 모듈 설명), `pyproject.toml`(markers·주석), README(스택, DB 컨테이너, 마이그레이션 순서, 환경 변수 3개, 통합 테스트 준비), `docs/overview.md`(`users` 제약 이름), `core/clock.py` docstring, `docs/design-notes.md`(3.7 추가, 3.1·3.5 보정, "한눈에 보기"), `docs/roadmap.md` 체크.
  - 독립 리뷰 반영: 설계 노트의 풀 대기 설명을 "SQLAlchemy 기본 30초"로 정정(직접 정한 값이 아님), README `MONGODB_DB_NAME` 설명, overview 1단계 비고, auth 통합 테스트 주석(`uq_users_email`).
  - `git grep`으로 남은 MongoDB 흔적을 확인했다. 모두 job 쪽이다(`core/db/mongodb.py`, lifespan의 Mongo 클라이언트·job 인덱스, `get_db`, job 통합 fixture, `pymongo`, `MONGODB_*`).
- ■ 4단계 완료 — 모든 작업 완료.

## spec·plan과 달라진 점 (2026-12-16 변경)
- T9: 통합 `test_main.py`의 `users` 인덱스 확인 삭제를 T10에서 T9로 당겼다. 기본 `uv run pytest`도 수집 단계에서 통합 모듈을 import해, 지운 상수 import가 기본 실행을 깨뜨리기 때문이다.
- T10: 앱 통합 테스트의 DB 바꿔치기를 헬퍼 함수 `patch_app_databases` 대신 fixture `app_databases`로 만들었다. `db`·`engine` fixture를 함께 요청하게 강제해, 새 테스트가 스키마 준비 없이 앱을 띄우는 일을 막는다.

## 완료 체크리스트 (2026-12-16 변경)
- [x] `uv run ruff check .`, `uv run ruff format .` 통과
- [x] 레이어 규칙 준수: 저장소만 DB·드라이버 예외를 다루고, 서비스는 내부 예외만 다룬다(서비스 코드 변경 없음)
- [x] spec의 에러 케이스를 테스트로 확인: 이메일 중복·ID 충돌(실제 PostgreSQL), NUL 이메일 400(라우터), DB 연결 실패 시 기동 실패(단위·리뷰어 실측)
- [x] `uv run pytest`(343개), `uv run pytest -m integration`(29개) 통과
- [x] README(환경 변수, 실행 순서), `backend/CLAUDE.md` 고유 모듈, `docs/overview.md`, `docs/design-notes.md` 갱신
- [x] API가 바뀌지 않아 README API 표와 `/redoc` example은 그대로다
- [x] task.md 체크리스트(T7~T11) 모두 완료

## 변경: DB 에러 로그의 쿼리 값 (버그)
- 문제: SQLAlchemy 에러 문자열에 `[parameters: ...]`가 붙어, 쿼리가 실패하면(타임아웃 등) 이메일·비밀번호 해시·유저 ID가 500 traceback(uvicorn)과 operator 경고에 실린다. `component-billing-daily` 코드 리뷰에서 찾았다.
- 수정: `create_db_engine`에 `hide_parameters=True`. PostgreSQL 메시지 자체에 든 값(형 변환 실패, 유니크 위반 DETAIL)은 숨겨지지 않음을 실측했다(형 변환 실패는 입력 검증, `users` 유니크 위반은 예외 변환이 막는다. 사용 구간 배타 제약 위반 DETAIL은 랜덤 ID와 시각뿐이라 두었다).
- 확인: 통합 테스트 `test_postgres_errors.py`(값과 상관없이 실패하는 쿼리의 에러 문자열·repr에 값이 없음)가 수정 전 실패, 수정 후 통과. 단위 884·통합 51 통과.
