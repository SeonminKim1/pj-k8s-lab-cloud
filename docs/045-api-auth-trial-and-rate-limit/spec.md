# API: auth-trial-and-rate-limit

체험 계정 로그인 API를 새로 열고, 가입·로그인·체험 계정 로그인에 시도 제한을 붙인다. 가입·로그인의 나머지 동작과 토큰은 `docs/003-api-auth/spec.md` 그대로다.

## 공통

### 체험 계정
| 항목 | 값 | 근거 |
|---|---|---|
| 유저 ID | `trial` 고정(`TRIAL_USER_ID`) | 일반 유저 ID는 `u` + 16진수 12자라 겹치지 않는다. operator가 이름으로 체험 계정을 알아본다 |
| 이메일 | `trial@k8slab.invalid` 고정 | `.invalid`는 가입 형식 검증이 거절하는 예약 도메인이라 누구도 이 이메일로 가입할 수 없다(실측) |
| 비밀번호 해시 | 만들 때 32바이트 랜덤 값을 해시하고 원문은 버린다 | 이메일·비밀번호 로그인은 항상 `USER_INVALID_CREDENTIALS`다. 해시 형식은 일반 유저와 같아 검증 코드가 갈리지 않는다 |
| `Tenant` | 일반 유저와 같다(가입처럼 만들고, workspace 생성 때 보정) | |
| 개수 한도 | Quota `count/workspaces.k8slab.io`를 1로 둔다(operator). 실행 한도 Quota는 일반 유저와 같다 | PRD "체험 계정의 개수 한도" |

- 체험 계정은 지우거나 초기화하지 않는다. 운영자가 손으로 지우면(유저 행과 `Tenant`) 다음 체험 계정 로그인이 다시 만든다. 같은 ID라 예전 과금 기록이 새 계정에 이어 보인다. 받아들인다.
- (051에서 바뀜: 체험 계정의 개수 한도도 일반 유저와 같은 10개다. 시연용 workspace를 미리 만들어 두고 방문자도 만들어 볼 수 있게.) 아래는 045 당시의 규칙이다.
- workspace 1개를 방문자 모두가 나눠 쓴다. 먼저 온 방문자가 만들었으면 다음 방문자는 그것을 쓰고, 새로 만들면 개수 한도 400이다. 콘솔 안내는 `ui-login-trial`이 정한다.
- 만든 뒤에 개수 한도를 바꾸면 operator가 다음 반영(최대 `OPERATOR_RECONCILE_INTERVAL_S`)에서 Quota를 고친다. 이미 있는 workspace는 지우지 않는다(Quota는 새 생성만 막는다).

### 시도 제한
| 묶음(bucket) | 키 | 세는 API | 기본 한도 |
|---|---|---|---|
| IP | 클라이언트 IP. IPv6는 앞 64비트(/64)로 묶는다(한 회선이 /64 전체를 받아 주소를 바꿔 가며 피할 수 있다) | 가입, 로그인, 체험 계정 로그인(셋을 합쳐 센다) | 60초에 20번 |
| 이메일 | 정규화한 로그인 이메일(`normalize_email`) | 로그인 | 900초(15분)에 10번 |

- **세는 방식**: 키마다 최근 시도 시각을 창(window) 길이만큼 보관한다(sliding window log). 요청이 오면 창 밖 시각을 버리고, 남은 수가 한도 이상이면 거절한다. 아니면 지금 시각을 더하고 통과한다.
- **거절한 요청은 세지 않는다**: 세면 계속 보내는 동안 영원히 풀리지 않는다.
- **성공한 시도도 센다**: 결과를 기다리지 않고 셀 수 있어 검증 전에 끝난다. 정상 유저가 1분에 20번, 15분에 10번 로그인할 일은 없다.
- **다시 시도까지의 초**: 가장 오래된 시도가 창을 벗어나는 때까지를 올림한 정수(최소 1)다.
- **시각**은 단조 시계(`time.monotonic`)로 잰다. 벽시계가 바뀌어도 창이 늘거나 줄지 않는다. 테스트는 시계를 주입한다.
- **메모리 상한**: 묶음마다 키를 10,000개까지 두고, 보관할 시각 수(키 × 한도)가 200,000을 넘지 않게 한도가 크면 키 상한을 줄인다. 무작위 이메일로 표를 키우는 공격을 막는다.
  - 키는 마지막 시도 순서로 둔다(거절된 시도도 친다). 표가 차면 가장 오래 시도가 없던 키부터 앞의 16개까지 보며, 창이 지났거나 한도 아래인 키를 지운다.
  - **한도에 걸린 키는 지우지 않는다**. 지우면 0부터 다시 세어 제한이 풀린다(새 키로 표를 채워 피해자 이메일의 제한을 푸는 공격, 코드 리뷰에서 찾음).
  - 본 키가 모두 한도에 걸렸으면 새 키를 429로 거절한다(fail closed). 그런 공격 중에는 새 방문자도 막히는 대가를 받아들인다.
- **저장 위치**: API 프로세스 메모리다(API는 하나만 실행). 재시작하면 처음부터 센다.
- **동시성**: 확인과 기록 사이에 `await`가 없어 같은 이벤트 루프의 요청끼리 겹치지 않는다. 그래서 제한기는 이벤트 루프에서 불러야 한다(`async def` 의존성이나 서비스 안. 동기 `def` 의존성은 스레드 풀에서 돌아 이 보장이 깨진다).
- **검사 순서**
  - IP 묶음은 의존성으로 센다. 필드 형식이 틀린 요청(스키마 오류)도 센다. JSON 문법이 깨진 요청은 FastAPI가 의존성보다 먼저 400으로 거절해 세지 않는다(`fastapi/routing.py`). 해시 풀을 쓰지 않으므로 받아들인다.
  - 이메일 묶음은 본문 검증 뒤, 비밀번호 검증 전이다. 형식 오류 400은 이메일 묶음을 세지 않는다.
  - IP 묶음을 통과해 센 뒤 이메일 묶음에서 거절돼도 IP 기록은 되돌리지 않는다. 시도는 시도로 센다.
- **받아들이는 대가**
  - 남의 이메일로 15분에 10번 보내면 그 사람의 로그인이 15분 막힌다. 비밀번호 대입을 막는 값으로 받아들인다.
  - 강의실처럼 공인 IP 하나 뒤의 여럿이 함께 누르면 1분에 20번에 걸릴 수 있다. 환경 변수로 올린다.
- 거절 로그는 WARNING 한 줄이다. 묶음 이름과 다시 시도까지의 초만 남긴다. IP·이메일은 남기지 않는다(개인정보).

### 클라이언트 IP
- uvicorn의 proxy headers가 정한 `request.client.host`를 쓴다. 없으면 빈 문자열 하나를 키로 쓴다. 그런 요청은 모두 한 묶음이 되지만, uvicorn 뒤에서는 항상 주소가 있어 실제로는 생기지 않는다.
- **위조 경로는 Ingress가 아니라 클러스터 안이다**
  - Ingress로 오는 요청: Traefik은 믿는 주소(`forwardedHeaders.trustedIPs`)가 없으면 클라이언트가 보낸 `X-Forwarded-For`를 버리고 자기가 본 주소로 채운다. 이 저장소의 Traefik 설정(`deploy/app/overlays/prod/tls.yaml`)에도 믿는 주소가 없다.
  - 클러스터 안의 요청: 지금 API는 `--forwarded-allow-ips "*"`라 누가 보낸 `X-Forwarded-For`든 맨 왼쪽 값을 쓴다(uvicorn 0.56 `get_trusted_client_address`). API Pod에는 NetworkPolicy가 없어 노트북 Pod가 `api` Service를 바로 부를 수 있다. 체험 계정으로 누구나 노트북을 얻으므로, 요청마다 헤더를 바꿔 IP 묶음을 피할 수 있다.
- **막는 법**
  - API Pod에 NetworkPolicy를 붙여 Traefik(네임스페이스 `kube-system`의 Traefik Pod)에서 오는 요청만 받는다. postgres의 NetworkPolicy(`deploy/app/base/network-policy.yaml`)와 같은 방식이다.
  - 믿을 프록시도 좁힌다. `backend/Dockerfile`의 `--forwarded-allow-ips "*"`를 지우고 환경 변수 `FORWARDED_ALLOW_IPS`(uvicorn이 직접 읽는다)로 둔다. 배포는 k3s·k3d 기본 Pod 대역 `10.42.0.0/16`이고, 이미지 기본값은 uvicorn 기본(`127.0.0.1,::1`)이다.
- **VM에서 실제 IP가 보이는지 확인한다**: k3s의 Traefik 앞단(ServiceLB)이 출발 주소를 바꾸면(SNAT) Traefik이 본 주소가 Pod 대역이 되어 모든 방문자가 같은 IP로 보인다(위조는 생기지 않는다. Traefik이 헤더를 새로 쓰기 때문이다). 확인 방법과 고치는 법(Traefik Service의 `externalTrafficPolicy: Local`)은 `plan.md`에 둔다.

### 환경 변수
| 이름 | 기본값 | 규칙 |
|---|---|---|
| `AUTH_IP_LIMIT` | `20` | 1~1000의 정수. 아니면 API가 시작하지 않는다 |
| `AUTH_IP_WINDOW_S` | `60` | 1~86400의 정수 |
| `AUTH_EMAIL_LIMIT` | `10` | 1~1000의 정수 |
| `AUTH_EMAIL_WINDOW_S` | `900` | 1~86400의 정수 |
| `FORWARDED_ALLOW_IPS` | uvicorn 기본(`127.0.0.1,::1`) | uvicorn이 읽는다. 배포는 `10.42.0.0/16` |

### 429 응답
- 에러 식별자 `AUTH_RATE_LIMITED`(`auth_rate_limited`, 429), 메시지 "시도가 너무 많습니다. 잠시 후 다시 시도해 주세요."
- 헤더 `Retry-After: <초>`(정수). 본문은 다른 에러와 같은 `{code, message}`다.
- OpenAPI에서 가입·로그인·체험 계정 로그인에 429를 적는다.

---

## API: 체험 계정 로그인
- **Method & Path**: `POST /api/v1/auth/trial`
- **설명**: 공용 체험 계정의 access token을 발급한다. 체험 계정이 없으면 만든다.
- **Request**: 없음(body를 보내도 무시한다)
- **Response**: `200`, 로그인과 같은 토큰 응답(`access_token`, `token_type`, `expires_in`)
- **비즈니스 로직 단계**
  1. IP 묶음을 센다. 넘으면 429.
  2. `UserService.find_user("trial")`로 찾는다.
  3. 없으면 만든다.
     1. 위 "체험 계정" 값으로 유저를 저장한다. 해시는 해시 풀에서 만든다. 가입의 `register`는 ID 충돌 때 새 ID로 다시 시도하고 이메일 충돌을 400으로 바꾸므로 쓰지 않는다. 고정 ID로 한 번만 넣는 메서드를 따로 둔다.
     2. 유저 ID나 이메일이 이미 있다는 충돌이 나면(동시에 처음 부른 경우) 다시 찾는다. 그래도 없으면 500이다.
     3. 이 요청이 만들었으면 `TenantRepository.ensure("trial")`를 부른다. 실패는 가입처럼 경고 로그만 남긴다(`docs/003-api-auth/spec.md` 가입 2단계).
  4. 체험 계정 ID로 토큰을 만들어 돌려준다.
- **에러 케이스**
  | 상황 | 에러 식별자 | 결과 |
  |---|---|---|
  | IP 묶음 초과 | `AUTH_RATE_LIMITED` | 429, `Retry-After` |
  | DB 실패, 충돌 뒤에도 체험 계정 없음 | `unknown_error` | 500 |
  | `Tenant` 생성 실패 | 없음 | 200(경고 로그만) |
- **의존 리소스**: `UserService`(PostgreSQL `users`, 해시 풀), `TenantRepository`, 토큰 발급, 시도 제한기

## API: 가입 (바뀌는 것)
- 1단계 앞에 IP 묶음을 센다. 넘으면 429(`AUTH_RATE_LIMITED`).
- 나머지 단계와 에러는 그대로다.

## API: 로그인 (바뀌는 것)
- 1단계 앞에 IP 묶음을, 본문 검증 뒤·비밀번호 검증 전에 이메일 묶음을 센다. 넘으면 429(`AUTH_RATE_LIMITED`).
- 체험 계정 이메일로 로그인하면 일반 이메일처럼 `USER_INVALID_CREDENTIALS`(401)다.

## operator: `Tenant` 반영 (바뀌는 것)
- 개수 Quota 값을 `Tenant` 이름으로 정한다. `trial`이면 1, 아니면 `MAX_WORKSPACES_PER_USER`(10)다.
- 쿼터 조회 API(`docs/028-api-quota/spec.md`)는 Quota `status`를 읽으므로 체험 계정에는 한도 1이 그대로 보인다.

## 확인 필요
- 없음.
