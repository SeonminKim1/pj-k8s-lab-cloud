# API: auth

가입, 로그인(access token 발급), 내 정보 조회 API와 보호된 API가 쓰는 현재 유저 의존성이다. 가입·자격 증명 확인·조회 규칙은 `domain-user`(`UserService`)를 그대로 쓰고, 가입한 유저의 `Tenant` CR은 `domain-workspace-crd`의 `TenantRepository.ensure`로 만든다.

## 공통

### 토큰 (JWT)
| 항목 | 값 | 근거 |
|---|---|---|
| 알고리즘 | HS256 고정. 검증할 때도 HS256만 허용한다 | 서명·검증이 같은 프로세스라 대칭 키로 충분하다. 허용 알고리즘을 고정해 `none`·다른 알고리즘 토큰을 막는다 |
| claim | `sub`(유저 ID), `iat`, `exp`. 셋 다 필수 | 이메일·해시는 넣지 않는다(PRD "토큰 내용") |
| 만료 | `iat` + `JWT_EXPIRE_MINUTES`분. 시계 오차 허용(leeway)은 0이다 | `CLAUDE.md` "토큰". 발급과 검증이 같은 서버다 |
| 그 밖의 claim | `iat`는 정수인지만 본다(미래 시각, `iat > exp`도 통과). `nbf`·`iss`는 보지 않는다 | 우리 키로 서명된 토큰만 여기까지 오고, 우리 서버는 이런 값을 만들지 않는다 |
| 시각 | `iat`·`exp`는 주입한 `Clock`의 현재 시각을 초 단위로 내림한 값이다. 만료 검증도 같은 `Clock`의 현재 시각으로 한다 | JWT 시각(NumericDate)은 초 단위다. 발급과 검증의 시각 기준을 하나로 두어 테스트가 시각을 고정할 수 있다 |

### 환경 변수
| 이름 | 필수 | 기본값 | 규칙 |
|---|---|---|---|
| `JWT_SECRET_KEY` | 예 | 없음 | UTF-8로 32바이트 이상. 없거나 짧으면 API가 시작하지 않는다 |
| `JWT_EXPIRE_MINUTES` | 아니요 | `60` | 1~1440(하루) 사이의 정수(ASCII 숫자만). 아니면 API가 시작하지 않는다. 상한은 사실상 만료 없는 토큰을 막기 위해 둔다 |
| `K8S_REQUEST_TIMEOUT_S` | 아니요 | `5` | `domain-workspace-crd`에서 정의. 쿠버네티스 요청 하나의 전체 시간(초)이다. 가입의 `Tenant` 생성 요청에도 쓴다 |

- **쿠버네티스 클라이언트는 자동 재시도를 하지 않는다**: 공식 클라이언트는 설정이 없으면 urllib3 기본값으로 연결 실패를 3번 더 시도한다(실측: 타임아웃 1초에 4초). 재시도는 호출하는 쪽이 정한다. 서버가 닫은 유휴 연결을 다시 쓰다 실패하는 드문 경우도 다시 시도하지 않는다. 가입은 workspace 생성 때 보정하므로 다시 시도하지 않는다.
- 쿠버네티스 접속 설정(클러스터 안이면 서비스 계정, 밖이면 kubeconfig 현재 컨텍스트)을 읽지 못하면 API가 시작하지 않는다. 설정 누락은 배포 실수라 빨리 드러나게 한다. 기동 때 클러스터에 실제로 붙어 보지는 않는다. 클러스터가 잠시 내려가 있어도 가입·로그인은 되어야 하기 때문이다.
- 비밀 키를 바꾸면 이미 발급한 토큰은 모두 401이 된다. 다시 로그인하면 되므로 감수한다.
- 비밀 키는 로그·에러 메시지에 남기지 않는다.

### 경로
- 모든 API는 `/api/v1` 아래에 둔다(`CLAUDE.md` "API 경로").

### 요청 검증 에러 (422 → 400)
- FastAPI의 요청 검증 에러를 첫 번째 에러의 필드에 맞는 `ErrorEnum` 하나로 바꿔 400으로 응답한다.

  | 첫 번째 에러의 필드 | 에러 식별자 |
  |---|---|
  | body의 `email`(누락 포함) | `USER_INVALID_EMAIL` |
  | body의 `password`(누락 포함) | `USER_INVALID_PASSWORD` |
  | 그 밖(body 없음, JSON 깨짐, JSON 객체가 아님, `Content-Type: application/json`이 아님, 다른 필드) | `INVALID_PARAMETER` |
- 응답 본문은 다른 비즈니스 에러와 같은 `{code, message}`다. 입력값과 Pydantic 에러 내용은 응답과 로그에 싣지 않는다(`CLAUDE.md` "에러 상태 코드").
- OpenAPI 문서의 모든 경로에서 422를 없앤다.
- body의 정의되지 않은 필드는 무시한다.

### 현재 유저 의존성
보호된 API는 이 의존성으로 유저를 받는다. 아래 단계 중 하나라도 실패하면 모두 `AUTH_INVALID_TOKEN`(401)이다. 실패 이유는 응답으로 구분하지 않는다. 응답 본문은 다른 에러와 같은 `{code, message}`이고(FastAPI `HTTPBearer` 기본 응답 `{"detail"}`을 쓰지 않는다), 헤더에 `WWW-Authenticate: Bearer`를 붙인다(RFC 6750). 로그인 실패 401(`USER_INVALID_CREDENTIALS`)에는 붙이지 않는다. Bearer 토큰으로 다시 시도하라는 뜻이라 클라이언트가 토큰 만료로 오해하기 때문이다.
1. `Authorization` 헤더가 `Bearer <토큰>` 형식인지 본다. scheme은 대소문자를 무시한다. 헤더가 없거나, scheme이 다르거나, 토큰이 비었으면 실패다.
2. 서명(HS256)과 `exp`를 검증한다. `sub`·`iat`·`exp` 중 하나라도 없으면 실패다.
3. `sub`가 유저 ID 형식(`models/k8s_names.py`)을 만족하는지 본다. 아니면 DB를 조회하지 않고 실패다.
4. `UserService.find_user(sub)`로 유저를 찾는다. None이면 실패다.
5. 유저(`User`)를 돌려준다.

- 유저 조회 중 DB가 실패하면 401이 아니라 500이다(전역 핸들러). 인증 실패와 서버 장애를 섞지 않는다.
- OpenAPI에는 HTTP Bearer 보안 스킴으로 등록한다. `/docs`의 Authorize에 로그인 응답의 `access_token`을 넣어 호출한다.

### 유저 응답 (`UserResponse`)
가입과 내 정보 조회가 함께 쓴다.
| 필드 | 타입 | 설명 |
|---|---|---|
| `id` | str | 유저 ID |
| `email` | str | 정규화한 이메일 |
| `created_at` | datetime | 가입 시각(UTC, 밀리초) |

- `password_hash`는 없다. 응답 모델은 `User`와 별개로 두고 필드를 골라 옮긴다.

---

## API: 가입
- **Method & Path**: `POST /api/v1/auth/signup`
- **설명**: 이메일과 비밀번호로 유저를 만들고, 그 유저의 `Tenant` CR을 만든다. 토큰은 주지 않는다.
- **Request (body, JSON)**
  | 필드 | 타입 | 필수 | 규칙 |
  |---|---|---|---|
  | `email` | str | 예 | `Email`(가입 이메일 형식, 정규화) |
  | `password` | str | 예 | `Password`(8~128자) |
- **Response**: `201`, `UserResponse`
- **비즈니스 로직 단계**
  1. `UserService.register(email, password)`를 호출한다. 유저는 여기서 커밋된다.
  2. `TenantRepository.ensure(유저 ID)`로 `Tenant`를 만든다(이미 있으면 그대로 둔다).
     - 어떤 예외든(쿠버네티스 4xx·5xx, 연결 실패, 타임아웃) 잡아서 경고 로그를 남기고 3단계로 간다. 로그에는 유저 ID, 예외와 스택(쿠버네티스 응답 본문 포함)이 남는다. 이메일·비밀번호는 넣지 않는다.
     - 응답을 보내기 전에 끝까지 기다린다. 쿠버네티스 클라이언트는 자동 재시도를 하지 않으므로(아래 "쿠버네티스 클라이언트") 요청 하나는 `K8S_REQUEST_TIMEOUT_S` 안에 끝난다. 409면 조회 요청이 하나 더 있어 가장 오래 걸리면 그 두 배다.
  3. 만든 유저를 `UserResponse`로 돌려준다. 2단계 결과와 상관없이 응답이 같다.
- **에러 케이스**
  | 상황 | 에러 식별자 | 결과 |
  |---|---|---|
  | 이메일 누락·형식 오류(빈 값, 254자 초과, 표시 이름 포함, 비ASCII 등) | `USER_INVALID_EMAIL` | 400 |
  | 비밀번호 누락, 7자 이하, 129자 이상, 짝 없는 서로게이트 | `USER_INVALID_PASSWORD` | 400 |
  | body 없음, JSON 깨짐, JSON 객체가 아님 | `INVALID_PARAMETER` | 400 |
  | 이미 가입된 이메일(대소문자만 다른 것 포함) | `USER_EMAIL_DUPLICATED` | 400 |
  | DB 실패, 유저 ID 3번 연속 충돌 | `unknown_error` | 500 |
  | `Tenant` 생성 실패(거절, 연결 실패, 타임아웃) | 없음 | 201 (경고 로그만) |
- **의존 리소스**: `UserService`(PostgreSQL `users`, 해시 스레드 풀), `TenantRepository`(`Tenant` CR, API 서비스 계정의 `tenants` `create`·`get`)

## API: 로그인
- **Method & Path**: `POST /api/v1/auth/login`
- **설명**: 이메일과 비밀번호가 맞으면 access token을 발급한다.
- **Request (body, JSON)**
  | 필드 | 타입 | 필수 | 규칙 |
  |---|---|---|---|
  | `email` | str | 예 | `LoginEmail`(1~254자, UTF-8 인코딩 가능). 가입 형식 규칙은 적용하지 않는다 |
  | `password` | str | 예 | `LoginPassword`(1~128자, UTF-8 인코딩 가능) |
- **Response**: `200`
  | 필드 | 타입 | 설명 |
  |---|---|---|
  | `access_token` | str | JWT |
  | `token_type` | str | 항상 `bearer` |
  | `expires_in` | int | 발급 시각(`iat`)부터 만료까지의 초(`exp - iat`, `JWT_EXPIRE_MINUTES` × 60). 받은 시점의 실제 남은 시간은 1초 안쪽만큼 짧다 |
- **비즈니스 로직 단계**
  1. `UserService.authenticate(email, password)`로 유저를 확인한다.
  2. 그 유저 ID로 토큰을 만든다(위 "토큰").
  3. 토큰 응답을 돌려준다.
- **에러 케이스**
  | 상황 | 에러 식별자 | 결과 |
  |---|---|---|
  | 없는 이메일, 틀린 비밀번호, 가입 형식에 맞지 않는 이메일 | `USER_INVALID_CREDENTIALS` | 401 (같은 응답, 비슷한 시간) |
  | 이메일 누락, 빈 값, 254자 초과, 짝 없는 서로게이트 | `USER_INVALID_EMAIL` | 400 |
  | 비밀번호 누락, 빈 값, 129자 이상, 짝 없는 서로게이트 | `USER_INVALID_PASSWORD` | 400 |
  | body 없음, JSON 깨짐, JSON 객체가 아님 | `INVALID_PARAMETER` | 400 |
  | DB 실패 | `unknown_error` | 500 |
- **의존 리소스**: `UserService`, 토큰 발급(JWT 비밀 키·만료 설정, `Clock`)

## API: 내 정보 조회
- **Method & Path**: `GET /api/v1/users/me`
- **설명**: 현재 유저의 정보를 돌려준다.
- **Request**: `Authorization: Bearer <access_token>` (header, 필수)
- **Response**: `200`, `UserResponse`
- **비즈니스 로직 단계**
  1. 현재 유저 의존성으로 유저를 받는다.
  2. `UserResponse`로 돌려준다.
- **에러 케이스**
  | 상황 | 에러 식별자 | 결과 |
  |---|---|---|
  | 헤더 없음, Bearer가 아님(`Basic` 등), 빈 토큰 | `AUTH_INVALID_TOKEN` | 401 |
  | 서명 불일치, HS256이 아닌 알고리즘(`none` 포함), 형식 깨짐 | `AUTH_INVALID_TOKEN` | 401 |
  | 만료, `sub`·`iat`·`exp` 누락 | `AUTH_INVALID_TOKEN` | 401 |
  | `sub`가 유저 ID 형식이 아님, DB에 없는 유저 | `AUTH_INVALID_TOKEN` | 401 |
  | DB 실패 | `unknown_error` | 500 |
- **의존 리소스**: 현재 유저 의존성(`UserService.find_user`, PostgreSQL `users`)

---

## 새 `ErrorEnum`
| 식별자 | code | 상태 | 메시지 |
|---|---|---|---|
| `USER_INVALID_EMAIL` | `user_invalid_email` | 400 | 이메일 형식이 올바르지 않습니다. |
| `USER_INVALID_PASSWORD` | `user_invalid_password` | 400 | 비밀번호 형식이 올바르지 않습니다. |
| `AUTH_INVALID_TOKEN` | `auth_invalid_token` | 401 | 인증 토큰이 없거나 올바르지 않습니다. |

- 비밀번호 메시지에 "8~128자"를 쓰지 않는다. 로그인(1~128자)과 메시지를 함께 쓰기 때문이다. 길이 안내는 `/docs` 필드 설명과 콘솔이 맡는다.

## 동시 요청
| 상황 | 결과 |
|---|---|
| 같은 이메일로 동시에 가입 | `domain-user`대로 하나만 201, 나머지는 `USER_EMAIL_DUPLICATED` |
| 가입 직후 같은 유저의 `Tenant`를 다른 곳(workspace 생성 보정)이 동시에 만듦 | `ensure`가 409를 조회로 바꾸므로 둘 다 성공한다 |
| 같은 유저가 여러 번 로그인 | 매번 새 토큰을 발급한다. 이전 토큰도 만료까지 유효하다 |
| 토큰 검증 직후 유저가 사라짐 | 그 요청은 성공한다. 다음 요청부터 401이다(탈퇴가 없어 지금은 일어나지 않는다) |

## 의존 리소스
- PostgreSQL `users`(`domain-user`). 이 기능은 새 테이블·인덱스를 만들지 않는다.
- `Tenant` CR(`domain-workspace-crd`). 새 CRD·권한은 없다.
- 새 의존 패키지: JWT 라이브러리(PLAN에서 정한다).
- 문서 갱신: README API 표, README 환경 변수(`JWT_SECRET_KEY`, `JWT_EXPIRE_MINUTES`).

## 알려진 위험 (범위 밖)
- **로그인 시도 횟수 제한이 없다**: 로그인 요청을 대량으로 보내면 argon2 검증이 해시 풀(`PASSWORD_HASH_CONCURRENCY`)에 쌓여 다른 가입·로그인이 밀리고, 알려진 이메일에 대한 비밀번호 무차별 대입도 막지 못한다. PRD에서 rate limit을 범위 밖으로 정했다. 외부에 공개하기 전에 `api-auth-rate-limit`(로드맵)으로 막는다.

- **클러스터 장애 동안 가입한 유저는 `Tenant`가 없다**: 가입은 성공하지만 workspace를 만들기 전까지 아무도 `Tenant`를 다시 만들지 않는다. 다시 만드는 일은 `api-workspace`가 맡는다(`CLAUDE.md` "유저·인증"). 그동안 가입 응답은 요청 타임아웃(최대 두 배)만큼 늦고, 그 시간 동안 이벤트 루프 기본 스레드 풀의 스레드 하나를 잡는다(`call_k8s`).
- **요청이 취소돼도 `Tenant`가 생길 수 있다**: 쿠버네티스 호출은 스레드에서 돌아 취소되지 않는다. 유저는 이미 커밋됐으므로 문제없다.

## 다른 기능에 넘기는 규칙
| 기능 | 지켜야 할 것 |
|---|---|
| `api-job-*`, `api-usage` | 현재 유저 의존성으로 유저를 받고, `owner_id`는 그 유저의 ID만 쓴다. 401 응답 문서를 엔드포인트에 붙인다 |
| `api-job-*`, `api-usage` | 경로는 `/api/v1` 아래에 둔다. 새 필드의 검증 에러가 필드별 코드가 필요하면 위 "요청 검증 에러" 표에 추가한다 |
| `api-workspace` | 생성 전에 `TenantRepository.ensure`를 다시 부른다. 가입 때 `Tenant` 생성이 실패했을 수 있다 |
| `ui-login` | 로그인 응답의 `access_token`을 Bearer로 보낸다. 어느 API든 401(`auth_invalid_token`)이면 로그인 화면으로 보낸다. `expires_in`으로 만료를 미리 알 수 있다 |
