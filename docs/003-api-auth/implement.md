# IMPLEMENT: api-auth

## 진행 기록
- ▶ 1단계 (순차) T1 시작 — 라우터가 쓸 요청·응답·에러 스키마, 새 `ErrorEnum`, 검증 에러 → 필드별 코드 매핑을 먼저 만든다.
- ✔ T1 완료 — `schemas/auth_request.py`, `auth_response.py`, `user_response.py`, `error_response.py`, `common_response.py`, `core/exception/validation.py`, `ErrorEnum` 3개, `tests/test_validation.py`, `tests/test_common_response.py`. 테스트 128개 통과.
  - 독립 리뷰 반영: `created_at`이 Pydantic 기본 직렬화로 마이크로초 6자리(`.123000Z`)로 나가 example·"밀리초" 설명과 달랐다. 응답 시각 타입 `ResponseDatetime`(UTC·밀리초·`Z`)을 `schemas/common_response.py`에 두었다(plan에 없던 파일, 이후 job 응답도 쓴다). 깨진 JSON의 `loc`이 `("body",)`로도 온다는 실측에 맞춰 주석을 고쳤다.
- ■ 1단계 완료 — 다음: 2단계 T2 (JWT 설정과 토큰 서비스)
- ▶ 2단계 (순차) T2 시작 — 토큰 발급·검증을 PyJWT 하나로 감싸고, 만료를 주입한 시계로 비교한다.
- ✔ T2 완료 — `pyjwt` 2.15.1, `core/auth_settings.py`, `services/token_service.py`, `tests/conftest.py`(autouse JWT 키), `tests/test_auth_settings.py`, `tests/test_token_service.py`. 기본 167개, 통합 19개 통과.
  - 고정 시각 토큰을 테스트에서 PyJWT 기본 옵션으로 디코드하자 시스템 시각 기준 만료로 실패했다. 서비스가 `Clock`으로 직접 만료를 비교해야 하는 이유와 같다.
  - 독립 리뷰: 고칠 것 없음(공격 토큰 35종에서 500 없음). `JWT_EXPIRE_MINUTES`를 ASCII 숫자 1~1440으로 좁히고, `iat`·`nbf`·`iss`를 보지 않는 이유를 spec "토큰"에 적었다.
- ■ 2단계 완료 — 다음: 3단계 T3, T4 (auth 서비스, 앱 기반). 하나씩 진행한다.
- ▶ 3단계 (병렬) T3 시작 — 유저 서비스와 토큰 서비스를 묶어 가입·로그인·현재 유저 확인을 만든다.
- ✔ T3 완료 — `services/auth_service.py`, `tests/test_auth_service.py`, `tests/fakes.py`(가짜 시계·저장소를 `test_user_service.py`·`test_token_service.py`에서 옮김, plan에 없던 파일). 테스트 177개 통과.
  - 독립 리뷰: 고칠 것 없음. 없는 이메일 로그인·중복 가입은 서비스 계층에서 이미 확인했고, HTTP에서는 T5 에러 표 테스트가 다룬다.
- ▶ 3단계 (병렬) T4 시작 — lifespan 맨 앞 설정 로드, 검증 에러·401·500 핸들러, OpenAPI 422 제거.
- ✔ T4 완료 — `main.py`, `core/openapi.py`, `tests/test_main.py`(키 없음), `tests/test_openapi.py`. 기본 180개, 통합 19개 통과.
  - 독립 리뷰: 고칠 것 없음. 실제 앱에 임시 라우트를 붙여 검증 에러 응답·DEBUG 로그에 입력값이 없음, 401에만 `WWW-Authenticate`, 500 본문이 `UNKNOWN_ERROR_BODY`, `/openapi.json`에 422 없음을 확인했다. 500 대표 테스트는 task.md대로 T6에서 만든다.
- ■ 3단계 완료 — 다음: 4단계 T5 (의존성 조립과 라우터 연결)
- ▶ 4단계 (순차) T5 시작 — 의존성 조립과 라우터를 `/api/v1`에 연결하고 SPEC 에러 표를 HTTP로 확인한다.
- ✔ T5 완료 — `core/dependencies.py`(`get_current_user`, `CurrentUser`), `routers/auth_router.py`, `routers/user_router.py`, `main.py` 라우터 등록, `tests/test_auth_router.py`, `tests/test_dependencies.py`. 기본 225개, 통합 19개 통과.
  - 짝 없는 서로게이트는 테스트 클라이언트가 UTF-8로 인코딩하지 못해 요청 전에 실패했다. 실제 요청처럼 JSON 이스케이프(`"\\ud800"`)로 보낸다.
  - 독립 리뷰: 고칠 것 없음. `sub`·`iat` 누락도 HTTP로 확인하도록 추가. 실제 앱 OpenAPI에서 보안 스킴은 `/users/me`에만, 401 문서는 로그인·내 정보에, 가입은 201, 422 없음을 확인했고, `/me` 한 요청에 `AuthService`가 한 번만 만들어진다(의존성 캐시).
- ■ 4단계 완료 — 다음: 5단계 T6 (문서·보안 확인 테스트)
- ▶ 5단계 (순차) T6 시작 — 비밀번호가 응답·로그에 남지 않는지, example, 실제 앱 OpenAPI, 전역 500을 테스트로 고정한다.
- ✔ T6 완료 — `tests/test_auth_router.py`(비밀번호 노출, 요청·응답 example, OpenAPI), `tests/test_main.py`(전역 500 대표 테스트). 기본 232개 통과.
  - 독립 리뷰: 고칠 것 없음. 변이 검사로 테스트가 실제로 실패하는지 확인했다(핸들러가 errors·body를 로그·응답에 싣기, OpenAPI 후처리 연결 제거, 500에 예외 메시지 싣기·핸들러 제거). 테스트 순서를 바꿔도 통과. 케이스별 목적을 주석·id로 남겼다. `print` 같은 stdout 출력은 규칙("로그")의 범위 밖이라 확인하지 않는다.
- ■ 5단계 완료 — 다음: 6단계 T7 (통합 테스트와 문서)
- ▶ 6단계 (순차) T7 시작 — 실제 MongoDB 통합 테스트와 README·모듈 문서·설계 기록·로드맵 갱신.
- ✔ T7 완료 — `tests/integration/test_auth_api.py`, 루트 `README.md`(API 표, 환경 변수, 실행 시 `JWT_SECRET_KEY`), `backend/CLAUDE.md` 고유 모듈, `docs/design-notes.md` 4장(인증)·"한눈에 보기", `docs/roadmap.md`. 기본 232개, 통합 21개 통과.
  - 서버를 띄워 `/docs`·`/redoc`을 직접 확인하는 명령은 이 세션에서 실행 권한이 거부되어 하지 못했다. 같은 흐름은 통합 테스트(실제 lifespan·MongoDB·argon2·JWT)로, OpenAPI example은 T6 테스트로 확인했다.
- ■ 6단계 완료 — 모든 작업 완료.
- T7 독립 리뷰 반영: design-notes의 "401 케이스 12가지"를 "11가지와 만료"로, "한눈에 보기"의 "35종이 모두 401"을 테스트로 확인한 것과 리뷰어 실험(500 없음)으로 나눠 고쳤다. 4.3에 버린 선택지와 대가를 채웠다.
- 코드 리뷰(`/code-review`) 반영
  - 로그인 401 문서 example이 `auth_invalid_token`이었다 → `LOGIN_ERROR_401`(`user_invalid_credentials`)로 분리하고 OpenAPI 테스트에 example code 확인을 더했다.
  - `WWW-Authenticate`를 토큰 401에만 붙인다(사용자 결정). spec 수정.
  - 검증 에러 필드 표가 전역이라는 점을 주석·`backend/CLAUDE.md`에 적었다.
  - 로그인 rate limit 없음(해시 풀 고갈·무차별 대입)은 범위 밖으로 두고 spec "알려진 위험", design-notes 4.4, 로드맵에 기록했다(사용자 결정).

## spec과 달라진 점
- `JWT_EXPIRE_MINUTES`에 상한 1440분과 ASCII 숫자 형식을 더했다(spec 수정).
- `WWW-Authenticate: Bearer`는 토큰 401에만 붙인다(spec 수정, 코드 리뷰).

## 완료 체크리스트
- [x] `uv run ruff check .`, `uv run ruff format .` 통과
- [x] 레이어 규칙·에러 표현(`ErrorEnum` / 상태 코드) 준수
- [ ] spec의 정상·에러 케이스를 `/docs`에서 직접 호출해 확인 — 서버 실행 권한이 거부되어 사용자 확인 대기. 같은 흐름은 통합 테스트로 확인
- [x] `uv run pytest`(232개), `uv run pytest -m integration`(21개) 통과
- [ ] `/redoc`에서 요청·응답 example이 실제 값으로 보임 — 화면 확인은 사용자 대기. example 값은 T6 테스트로 확인
- [x] README API 표·환경 변수 표 갱신
- [x] task.md 체크리스트 모두 완료

## 메모

## 변경: 2026-12-17 가입한 유저의 `Tenant` 만들기

### 진행 기록
- ▶ 1단계 (순차) T8 시작 — 쿠버네티스 클라이언트를 lifespan과 의존성에 연결하고, 자동 재시도를 끈다.
- ✔ T8 완료 — `core/k8s.py`(`retries = 0`), `core/dependencies.py`(`build_tenant_repository`, `get_k8s_api_client`, `get_k8s_request_timeout`, `get_tenant_repository`), `main.py`(클라이언트 생성·종료, 저장소 열기를 `_open_stores`로 분리), 테스트 `conftest.py`(autouse 가짜 클라이언트)·`test_main.py`·`test_k8s.py`·`test_dependencies.py`. 기본 408개, 통합 29개, k8s 36개 통과.
  - 실측: 닿지 않는 주소에 타임아웃 1초로 요청하면 재시도를 끈 뒤 1.02초에 `MaxRetryError`(끄기 전 4초는 문서 리뷰어 실측).
  - kubeconfig 기본 경로는 `kube_config.KUBE_CONFIG_DEFAULT_LOCATION`에 import 시점에 정해져, 테스트는 환경 변수가 아니라 상수를 바꾼다.
  - 독립 리뷰: 고칠 것 없음. 유휴 연결 재사용 실패도 재시도하지 않는다는 점을 spec에 적었다.
- ■ 1단계 완료 — 다음: 2단계 T9 (가입에서 `Tenant` 만들기)
- ▶ 2단계 (순차) T9 시작 — `SignupService`로 가입을 옮기고 가입 뒤 `Tenant`를 만든다. 실패는 경고 로그만 남긴다.
- ✔ T9 완료 — `services/signup_service.py`(새 파일), `auth_service.py`(`signup` 제거), `core/dependencies.py`(`get_signup_service`), `routers/auth_router.py`(가입 연결, `/docs` 설명), 테스트 `fakes.py`(`FakeTenantRepository`)·`test_signup_service.py`·`test_auth_service.py`·`test_auth_router.py`·`test_dependencies.py`·`test_job_router.py`·`integration/conftest.py`. 기본 416개, 통합 29개 통과.
  - k3d 동작 확인: 로컬 uvicorn으로 가입하자 201이고 `kubectl get tenant <유저 ID>`로 생성을 확인했다(확인 뒤 삭제). 닿지 않는 클러스터(타임아웃 1초)로 가입하면 1.07초에 201이고, stderr에 `Tenant 생성 실패(가입은 성공): user_id=...`와 `MaxRetryError` 스택이 남는다. 이메일·비밀번호는 로그에 없다.
  - 독립 리뷰: 고칠 것 없음. 통합 테스트의 `app_databases` 타입 표기를 `FakeTenantRepository`로 맞췄다.
- ■ 2단계 완료 — 다음: 3단계 T10 (문서 갱신)
- ▶ 3단계 (순차) T10 시작 — 고유 모듈·README·로드맵·설계 기록을 갱신한다.
- ✔ T10 완료 — `backend/CLAUDE.md`(`core/k8s.py`, `dependencies.py`, `auth_service.py`, `signup_service.py`), `README.md`(가입 설명, `K8S_REQUEST_TIMEOUT_S`), `docs/roadmap.md`(`domain-workspace-crd`·`api-auth` 수정 체크), `docs/design-notes.md`(4.5, "한눈에 보기").

### spec과 달라진 점
- 없음. plan과 달라진 점: `test_job_router.py`는 유저를 가입 API로 만들어 `get_tenant_repository`도 가짜로 덮어야 했다(plan은 "바꾸지 않는다"로 적었다).

### 완료 체크리스트
- [x] `uv run ruff check .`, `uv run ruff format .` 통과
- [x] 레이어 규칙·에러 표현 준수(새 `ErrorEnum` 없음)
- [x] spec의 정상·실패 케이스를 로컬 서버로 직접 호출해 확인(k3d 가입 → `Tenant` 생성, 닿지 않는 클러스터 → 201과 경고 로그)
- [x] `uv run pytest`(416개), `uv run pytest -m integration`(29개), `uv run pytest -m k8s`(36개, T10에서 다시 실행) 통과
- [x] `/redoc` 가입 설명 변경만 있고 요청·응답 example은 그대로(라우터 example 테스트 통과)
- [x] README API 표·환경 변수 표 갱신
- [x] task.md 체크리스트 모두 완료
