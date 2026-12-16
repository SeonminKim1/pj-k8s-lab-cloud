# PLAN: api-auth

경로는 모두 `backend/` 기준이다.

## 변경 파일

### `src/schemas/`
- **`auth_request.py`** (새 파일)
  - `SignupRequest`: `email: Email`, `password: Password`.
  - `LoginRequest`: `email: LoginEmail`, `password: LoginPassword`.
  - 요청 example 상수(`SIGNUP_EXAMPLES`, `LOGIN_EXAMPLES`). 이메일은 `example.com`을 쓴다.
- **`auth_response.py`** (새 파일): `TokenResponse(access_token, token_type="bearer", expires_in)`과 응답 example.
- **`user_response.py`** (새 파일): `UserResponse(id, email, created_at)`, `UserResponse.from_user(user)`로 필드를 골라 옮긴다. 응답 example.
- **`error_response.py`** (새 파일)
  - `ErrorResponse(code, message)`.
  - 상태 코드별 응답 문서 `ERROR_400`, `ERROR_401`, `ERROR_500`(모양 + 대표 example 하나).
  - `UNKNOWN_ERROR_BODY`: 전역 500 핸들러와 문서가 함께 쓰는 본문 상수.

### `src/models/`
- 변경 없음. 입력 타입은 `user_models.py`의 `Email`·`Password`·`LoginEmail`·`LoginPassword`를 그대로 쓴다.

### `src/repository/`
- 변경 없음.

### `src/services/`
- **`token_service.py`** (새 파일): `TokenService(settings=AuthSettings, clock=Clock)`. PyJWT를 감싸는 유일한 곳이다.
  - `issue(user_id) → TokenResponse`: `iat`=`int(clock.now().timestamp())`, `exp`=`iat + expire_minutes*60`, `sub`=유저 ID로 HS256 서명한다. `expires_in`=`exp - iat`.
  - `verify(token) → str`(유저 ID): `jwt.decode(algorithms=["HS256"], options={"require": ["sub", "iat", "exp"], "verify_exp": False, "verify_iat": False, "verify_nbf": False})`로 서명·필수 claim을 확인한다. 만료는 직접 비교한다. `iat`·`exp`가 int(bool 제외)이고 `clock` 현재 초 < `exp`여야 한다(PyJWT는 `verify_*`를 끄면 두 claim의 타입을 보지 않는다). 이어서 `is_user_id(sub)`를 확인한다. 실패하면 모두 `MyApiError(AUTH_INVALID_TOKEN)`.
  - 라이브러리의 만료 검증을 끄는 이유: PyJWT는 시스템 시각으로 비교하므로 주입한 `Clock`과 기준이 갈린다(SPEC "토큰" 시각).
- **`auth_service.py`** (새 파일): `AuthService(user_service=UserService, token_service=TokenService)`.
  - `signup(email, password) → UserResponse`: `register` 후 변환.
  - `login(email, password) → TokenResponse`: `authenticate` 후 `issue`.
  - `current_user(token: str | None) → User`: None이면 `AUTH_INVALID_TOKEN`. `verify` → `find_user`. None이면 `AUTH_INVALID_TOKEN`.
  - `me(user) → UserResponse`: 현재 유저를 응답으로 바꾼다. 라우터가 `User`의 필드를 직접 다루지 않게 하기 위해서다.

### `src/routers/`
- **`auth_router.py`** (새 파일): `APIRouter(prefix="/auth", tags=["auth"], responses={400, 500})`.
  - `POST /signup`(201): `auth_service.signup`. `Body(openapi_examples=SIGNUP_EXAMPLES)`.
  - `POST /login`(200): `auth_service.login`. 401은 이 엔드포인트의 `responses`에 붙인다.
- **`user_router.py`** (새 파일): `APIRouter(prefix="/users", tags=["users"], responses={401, 500})`.
  - `GET /me`: `CurrentUser`를 받아 `auth_service.me(user)`를 돌려준다. 입력이 없어 400은 문서에 넣지 않는다.
- **레이어 규칙의 예외**: 보호된 라우터는 `CurrentUser`(`models.User`)를 의존성으로 받는다. 라우터는 이 값을 읽거나 반환하지 않고 서비스에 그대로 넘기기만 한다. `backend/CLAUDE.md` "고유 모듈"에 적는다.

### `src/core/` / `src/main.py`
- **`core/auth_settings.py`** (새 파일): `AuthSettings(secret_key, expire_minutes)`(frozen dataclass, `secret_key`는 `repr=False`).
  - `load_auth_settings() → AuthSettings`: `JWT_SECRET_KEY`가 없거나 UTF-8 32바이트 미만이면, `JWT_EXPIRE_MINUTES`가 1 이상의 정수가 아니면 `RuntimeError`. 메시지에 키 값을 넣지 않는다.
  - 환경 변수를 import 시점이 아니라 호출 시점에 읽는다. `TestClient(app)` 스모크 테스트와 다른 테스트가 키 없이도 모듈을 불러올 수 있게 하기 위해서다.
- **`core/exception/my_exception.py`**: `USER_INVALID_EMAIL`, `USER_INVALID_PASSWORD`, `AUTH_INVALID_TOKEN`(SPEC "새 `ErrorEnum`").
- **`core/exception/validation.py`** (새 파일): `VALIDATION_FIELD_ERRORS = {"email": USER_INVALID_EMAIL, "password": USER_INVALID_PASSWORD}`와 `error_for_validation(errors) → ErrorEnum`. 첫 에러의 `loc`이 `("body", <필드>, ...)`이고 필드가 표에 있으면 그 항목, 아니면 `INVALID_PARAMETER`. `loc`만 읽는다(입력값을 다루지 않는다).
- **`core/openapi.py`** (새 파일): `build_openapi(app) → dict`. 기본 스키마를 만든 뒤 모든 operation의 `responses["422"]`와 `HTTPValidationError`·`ValidationError` 스키마를 지운다. 결과를 `app.openapi_schema`에 캐시한다.
- **`core/dependencies.py`**
  - `get_auth_settings(request)`: lifespan이 둔 `app.state.auth_settings`.
  - `get_token_service(settings)`: `SystemClock` 조립.
  - `get_auth_service(user_service, token_service)`.
  - `bearer_scheme = HTTPBearer(auto_error=False)`. 헤더 없음·Bearer가 아님·빈 토큰이면 None을 받고, 그 None을 서비스가 401로 바꾼다. 기본값(`auto_error=True`)은 `{"detail"}` 본문을 내므로 쓰지 않는다. OpenAPI 보안 스킴 등록은 이것으로 된다.
  - `get_current_user(credentials, auth_service) → User`, `CurrentUser = Annotated[User, Depends(get_current_user)]`. 이후 `api-job-*`가 이 타입을 쓴다.
- **`main.py`**
  - lifespan 맨 앞에서 `load_auth_settings()`를 불러 `app.state.auth_settings`에 둔다. 풀·DB를 열기 전이라 실패해도 정리할 것이 없다.
  - `RequestValidationError` 핸들러: `error_for_validation(exc.errors())`로 `{code, message}` 400. 로그를 남기지 않는다.
  - `MyApiError` 핸들러: 상태가 401이면 `WWW-Authenticate: Bearer` 헤더를 붙인다(로그인 실패 포함, RFC 7235는 401에 이 헤더를 요구한다).
  - 500 핸들러는 `UNKNOWN_ERROR_BODY`를 쓴다.
  - 두 라우터를 `prefix="/api/v1"`로 등록하고 `app.openapi = lambda: build_openapi(app)`로 바꾼다.

### 테스트
| 파일 | 확인하는 것 |
|---|---|
| `tests/test_auth_settings.py` | 키 없음·31바이트·`JWT_EXPIRE_MINUTES` 0·음수·숫자 아님 → `RuntimeError`이고 메시지에 키가 없음. 32바이트 통과, 기본 만료 60 |
| `tests/test_token_service.py` | 고정 시계로 발급 → 검증 왕복, `exp - iat` = 만료 초. 만료 경계(현재 = `exp`면 실패, `exp - 1`이면 통과). 다른 키, `alg: none`, HS512, 깨진 문자열, `sub`·`iat`·`exp` 각각 누락, `exp`가 문자열·bool, `sub`가 유저 ID 형식이 아님 → 모두 `AUTH_INVALID_TOKEN` |
| `tests/test_auth_service.py` | 가짜 저장소로: 토큰 None → 401, 정상 토큰 → 유저, DB에 없는 유저 → 401, 로그인 정상 → 토큰의 `sub`가 그 유저 ID |
| `tests/test_openapi.py` | body가 있는 작은 앱으로 `build_openapi`가 모든 operation의 422와 `HTTPValidationError`·`ValidationError` 스키마를 지움 |
| `tests/test_validation.py` | `error_for_validation`: email·password(누락 포함) → 필드 코드, `("body",)`·`("body", 1)`·다른 필드 → `INVALID_PARAMETER` |
| `tests/test_auth_router.py` | `TestClient(raise_server_exceptions=False)` + `dependency_overrides`(가짜 저장소 서비스, 고정 설정·고정 시계의 `get_token_service`). 만료 토큰은 고정 시계를 지나게 해서 만든다. SPEC 에러 표의 500 행은 여기서 확인하지 않는다(아래 `test_main.py`): SPEC 에러 표의 500을 뺀 모든 행의 상태·`code`. 401에 `WWW-Authenticate: Bearer`. 응답에 `password_hash` 없음. 형식이 틀린 가입에서 응답과 로그(`caplog`)에 비밀번호 없음. 요청 example을 실제로 보내 정상 응답, 응답 example이 schema로 검증됨. OpenAPI에 422·`HTTPValidationError`가 없고 Bearer 스킴이 있음 |
| `tests/test_main.py` | `JWT_SECRET_KEY` 없이 lifespan → `RuntimeError`, 해시 풀·Mongo 클라이언트를 만들지 않음. 전역 500 핸들러 대표 테스트 하나: `TestClient(app, raise_server_exceptions=False)`로 `/api/v1/users/me`의 저장소가 예외를 던지게 하면 500, 본문이 `UNKNOWN_ERROR_BODY`, 예외 메시지가 응답에 없음. 500은 엔드포인트 규칙이 아니라 전역 핸들러 하나의 동작이라 엔드포인트마다 테스트하지 않는다 |
| `tests/test_dependencies.py` | 토큰·auth 서비스 조립(`app.state.auth_settings` 사용) |
| `tests/integration/test_auth_api.py` | 실제 MongoDB + lifespan: 가입 → 로그인 → 내 정보 성공, 대소문자만 다른 이메일 재가입 400 |

- **`tests/conftest.py`** (새 파일): autouse fixture로 모든 테스트에 32바이트 이상의 `JWT_SECRET_KEY`를 넣는다. lifespan을 돌리는 기존 테스트(`test_main.py`의 풀 정리 테스트, 통합 테스트)가 키 없이 깨지지 않게 하고, 개발자 셸의 환경 변수와 상관없이 결과가 같게 하기 위해서다. 키 없음 테스트만 `monkeypatch.delenv`로 지운다.

### 문서
- 루트 `README.md`: API 표(3개), backend 환경 변수 표(`JWT_SECRET_KEY`, `JWT_EXPIRE_MINUTES`).
- `backend/CLAUDE.md` "고유 모듈": `auth_settings.py`, `token_service.py`(PyJWT는 여기서만), `auth_service.py`, `validation.py`(검증 에러 필드 표, 새 필드 코드는 여기에 추가), `openapi.py`(422 제거), `dependencies.py`의 `CurrentUser`.

## 데이터 변경
- 없음. `users`를 읽기만 하고 새 컬렉션·인덱스·필드가 없다.

## 외부 의존성
- 새 패키지: `pyjwt`(JWT 서명·검증). `uv add pyjwt`. 유지보수가 활발하고 HS256만 쓰므로 `cryptography` 추가 의존이 필요 없다. `python-jose`는 유지보수가 멈춰 쓰지 않는다.
- 외부 API 호출 없음.

## 리스크 / 확인할 것
- **PyJWT 옵션 동작**: `verify_exp=False`여도 `require`로 claim 존재를 확인하는지, `sub`가 문자열이 아니면 거절하는지 `test_token_service.py`에서 직접 확인한다. 버전을 올릴 때 이 테스트가 지켜 준다.
- **요청마다 DB 조회 1번**: 현재 유저 의존성이 매번 `users`를 `_id`로 조회한다. 기본 인덱스라 가볍고, 지워진 유저를 바로 막기 위해 PRD에서 정한 비용이다.
- **OpenAPI 후처리**: FastAPI가 422 응답을 자동으로 넣는 방식이 바뀌면 `build_openapi`가 놓칠 수 있다. 라우터 테스트의 "OpenAPI에 422 없음"이 잡는다.
- **로그인 401의 `WWW-Authenticate`**: 브라우저는 `Bearer` scheme에 로그인 창을 띄우지 않으므로 콘솔 동작에 영향이 없다.

## 변경: 2026-12-11 코드 리뷰 반영
- `main.py`: `WWW-Authenticate: Bearer`를 모든 401이 아니라 `AUTH_INVALID_TOKEN`에만 붙인다. 로그인 실패 401에 붙이면 클라이언트가 토큰 만료로 오해한다(사용자 결정).
- `schemas/error_response.py`: 로그인 전용 401 문서 `LOGIN_ERROR_401`(example `user_invalid_credentials`). `ERROR_401`은 토큰 에러만 다룬다.
- `core/exception/validation.py`: 필드 이름 표가 엔드포인트와 상관없이 적용된다는 점을 주석과 `backend/CLAUDE.md`에 적었다.
- 로그인 rate limit은 범위 밖으로 두고 spec "알려진 위험"과 로드맵에 기록했다(사용자 결정).

## 변경: 2026-12-17 가입한 유저의 `Tenant` 만들기
가입 뒤 `TenantRepository.ensure`를 부르고, 실패는 로그로만 남긴다. 쿠버네티스 클라이언트를 처음으로 앱 lifespan에 연결한다. 경로는 모두 `backend/` 기준이다.

### 변경 파일

#### `src/schemas/`, `src/models/`, `src/repository/`
- 변경 없음. `TenantRepository`(`domain-workspace-crd`)를 그대로 쓴다. 가입 응답 모양도 같다.

#### `src/services/`
- **`signup_service.py`** (새 파일): `SignupService(user_service=UserService, tenant_repository=TenantRepository)`.
  - `signup(email, password) → UserResponse`: `register` 뒤 `_ensure_tenant(user.id)`를 부르고 `UserResponse`를 돌려준다.
  - `_ensure_tenant(user_id) → None`: `ensure`를 부르고 `Exception`을 모두 잡아 `logger.warning(..., user_id, exc_info=True)`로 남긴다. `CancelledError`는 `BaseException`이라 잡히지 않는다(요청 취소는 그대로 전파). 로그 메시지에 이메일·비밀번호를 넣지 않는다.
  - 모듈 로거 `logging.getLogger(__name__)`. 앱에 로깅 설정이 없으므로 파이썬 기본 처리(경고 이상을 stderr)로 남는다. 로깅 설정은 이 기능에서 정하지 않는다.
  - `AuthService`에 저장소를 더하지 않고 나누는 이유: 현재 유저 의존성(`get_current_user`)이 `get_auth_service`를 받으므로, 거기에 저장소를 붙이면 `/users/me`와 job API 전체가 쿠버네티스 클라이언트에 의존하게 된다.
- **`auth_service.py`**: `signup`을 지운다(`SignupService`로 옮김). 로그인·현재 유저·내 정보는 그대로다.

#### `src/routers/`
- **`auth_router.py`**: `POST /signup`이 `get_signup_service`로 받은 `SignupService.signup`을 부른다. 경로·응답·문서는 그대로다.

#### `src/core/` / `src/main.py`
- **`core/k8s.py`**
  - `build_k8s_api_client`: 클라이언트 설정에 `retries = 0`을 넣어 urllib3 기본 재시도(연결 실패 3번)를 끈다(SPEC "쿠버네티스 클라이언트"). kubeconfig 경로는 `new_client_from_config(client_configuration=...)`로 같은 설정 객체를 쓴다. operator도 이 함수를 쓰지만 재시도는 kopf의 재처리가 맡으므로 같은 설정으로 둔다.
  - 모듈 docstring의 "lifespan 연결은 처음 쓰는 기능에서" 문장을 지운다.
- **`core/dependencies.py`**
  - `build_tenant_repository(api_client, request_timeout_s) → TenantRepository`: `CustomObjectsApi(api_client)`로 저장소를 만든다.
  - `get_k8s_api_client(request)`, `get_k8s_request_timeout(request)`: lifespan이 둔 `app.state.k8s_api_client`·`app.state.k8s_request_timeout_s`.
  - `get_tenant_repository(api_client, request_timeout_s)`: 요청마다 저장소를 만든다(`CustomObjectsApi`는 클라이언트를 감싸기만 해 가볍다).
  - `get_signup_service(user_service, tenant_repository)`. `get_auth_service`는 그대로다.
- **`main.py`** lifespan
  - JWT 설정 다음에 `load_k8s_request_timeout()`과 `build_k8s_api_client()`를 부른다. 설정이 틀리거나 kubeconfig가 없으면 해시 풀·DB를 열기 전에 기동이 실패한다(SPEC "환경 변수").
  - 클러스터 연결 확인은 하지 않는다.
  - 종료 때 가장 바깥 `finally`에서 `api_client.close()`를 부른다(urllib3 연결 풀 정리).
  - 주석 "API 프로세스는 클러스터 설정을 읽지 않는다"를 지운다.

#### `tests/`
- **`conftest.py`**: autouse fixture로 `src.main.build_k8s_api_client`를 가짜 클라이언트로 바꾼다. lifespan을 돌리는 테스트가 개발자의 kubeconfig에 기대지 않게 한다(CI에는 없다). 설정 실패를 보는 테스트만 다시 덮는다.
- **`fakes.py`**: `FakeTenantRepository`. `ensure` 호출한 유저 ID를 기록하고, 정해 둔 예외가 있으면 던진다.
- **`test_signup_service.py`** (새 파일, `test_auth_service.py`의 가입 테스트를 옮긴다): 가입하면 그 유저 ID로 `ensure`가 불린다. `ensure`가 `ApiException`(500)·`urllib3.exceptions.MaxRetryError`(실제 연결 실패·타임아웃의 예외)·`RuntimeError`를 던져도 응답이 같고, 경고 로그에 유저 ID가 있고 이메일·비밀번호가 없다(`caplog`). 이메일 중복이면 `ensure`를 부르지 않는다.
- **`test_auth_router.py`**: `get_tenant_repository`를 가짜로 바꾼다. `Tenant` 생성이 실패해도 가입은 201이고 본문이 같다.
- **`test_dependencies.py`**: `get_signup_service`, `get_tenant_repository`(`build_tenant_repository`), `get_k8s_api_client`·`get_k8s_request_timeout`의 조립을 확인한다.
- **`test_k8s.py`**: 만든 클라이언트의 설정에 `retries == 0`.
- **`test_main.py`**: 쿠버네티스 설정이 틀리면 기동이 실패하고 아무것도 열지 않는다. 뒤 단계(DB 확인)가 실패하면 쿠버네티스 클라이언트도 닫힌다.
- **`integration/conftest.py`** `app_databases`: yield fixture로 바꾸고 `get_tenant_repository`를 `FakeTenantRepository`로 덮은 뒤 teardown에서 지운다(`app.dependency_overrides`는 전역 `app`에 남는다). 통합 테스트가 개발 클러스터에 `Tenant`를 남기지 않게 하기 위해서다.
- 보호된 API 테스트(`test_job_router.py`, `test_main.py`의 500 테스트)는 바꾸지 않는다. 현재 유저 의존성이 쿠버네티스를 끌어오지 않기 때문이다.

### 데이터 변경
- 없음. 테이블·CRD·RBAC(`tenants` `get`·`create`는 이미 있다)를 바꾸지 않는다.

### 대안과 결정
| 대안 | 버린 이유 |
|---|---|
| `BackgroundTasks`로 응답 뒤에 `Tenant` 생성 | 응답은 빨라지지만 실패가 테스트·응답 어디에도 드러나지 않고, 콘솔이 가입 직후 workspace를 만들 때 `Tenant`가 아직 없을 가능성이 커진다. 지연은 요청 타임아웃으로 묶인다 |
| `Tenant` 생성이 실패하면 가입도 실패(유저 삭제) | DB와 쿠버네티스를 하나의 트랜잭션으로 묶을 수 없어 보상 삭제가 또 실패할 수 있다. `CLAUDE.md`가 "가입 성공 + workspace 생성 때 보정"으로 정했다 |
| 기동 때 클러스터 연결 확인 | 클러스터가 잠깐 내려가도 가입·로그인은 되어야 한다(SPEC "환경 변수") |

### 리스크 / 확인할 것
- 재시도를 끈 클라이언트에서 닿지 않는 클러스터로 요청 하나가 `K8S_REQUEST_TIMEOUT_S` 안에 끝나는지 T8에서 실측한다.
- 경고 로그가 uvicorn 실행에서 실제로 stderr에 보이는지 T2 동작 확인에서 본다.
- k3d에서 API를 띄워 가입한 뒤 `kubectl get tenant <유저 ID>`로 확인한다(확인 뒤 그 `Tenant`는 지운다).
