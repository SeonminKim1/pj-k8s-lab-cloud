# PLAN: api-auth-trial-and-rate-limit

## 변경 파일
경로는 `backend/` 기준이다(배포 파일은 저장소 루트 기준).

| 레이어 | 파일 | 바뀌는 것 |
|---|---|---|
| core | `src/core/auth_settings.py` | `RateLimitSettings`와 `load_rate_limit_settings()`: `AUTH_IP_LIMIT`·`AUTH_IP_WINDOW_S`·`AUTH_EMAIL_LIMIT`·`AUTH_EMAIL_WINDOW_S`. 형식은 `JWT_EXPIRE_MINUTES`처럼 ASCII 숫자만 받는다 |
| core | `src/core/exception/my_exception.py` | `AUTH_RATE_LIMITED`(429). `RateLimitedError(MyApiError)`가 `retry_after_s`를 담는다 |
| core | `src/main.py` | `MyApiError` 처리기가 `RateLimitedError`면 `Retry-After`를 붙인다. lifespan에서 설정을 읽고 제한기 둘을 `app.state`에 둔다 |
| core | `src/core/dependencies.py` | `get_ip_limiter`·`get_email_limiter`(`app.state`를 읽는 getter, 테스트가 덮어쓴다), `check_ip_rate_limit`(async 의존성, 클라이언트 IP로 센다), `get_trial_service`, 로그인 전용 `get_login_service`(이메일 제한기를 넣은 `AuthService`) |
| models | `src/models/user_models.py` | `TRIAL_USER_ID = "trial"`, `TRIAL_EMAIL = "trial@k8slab.invalid"` |
| services | `src/services/rate_limiter.py`(새) | `SlidingWindowLimiter(limit, window_s, monotonic, max_keys)`: `hit(key) -> int | None`(None이면 통과, 아니면 다시 시도까지의 초). 키 정리와 상한. `client_ip_key(host)`: IPv6는 /64로 묶는다 |
| services | `src/services/user_service.py` | `ensure_trial_user() -> User`: 찾고, 없으면 고정 ID로 `repository.insert`, 충돌이면 다시 찾는다. 만들었는지를 함께 돌려준다 |
| services | `src/services/trial_service.py`(새) | `TrialService.login()`: 체험 계정 보장 → 만들었으면 `Tenant` ensure(실패는 경고) → 토큰 발급 |
| services | `src/services/auth_service.py` | 이메일 제한기를 선택 인자로 받고, 있으면 `login`이 먼저 센다. 현재 유저 의존성(`get_auth_service`)은 제한기 없이 만든다. 넣으면 보호된 API 전체가 제한기를 끌어온다 |
| services | `src/services/tenant_manifests.py` | `_workspace_count_quota`가 `Tenant` 이름이 `trial`이면 1 |
| schemas | `src/schemas/error_response.py` | `ERROR_429`(OpenAPI) |
| routers | `src/routers/auth_router.py` | `POST /auth/trial`. 가입·로그인·체험에 IP 의존성과 429 문서 |
| 배포 | `backend/Dockerfile` | `--proxy-headers`만 남기고 `--forwarded-allow-ips "*"` 삭제 |
| 배포 | `deploy/app/base/api.yaml` | env `FORWARDED_ALLOW_IPS=10.42.0.0/16` |
| 배포 | `deploy/app/base/network-policy.yaml` | NetworkPolicy `api`: `from` 항목 **하나 안에** `namespaceSelector`(`kubernetes.io/metadata.name: kube-system`)와 `podSelector`(`app.kubernetes.io/name: traefik`)를 함께 둔다(둘을 나누면 OR가 되어 모든 네임스페이스의 Traefik 라벨 Pod나 kube-system 전체가 들어온다). 포트 8000만 |
| 배포 | `deploy/app/overlays/prod/tls.yaml` | Traefik HelmChartConfig에 `service.spec.externalTrafficPolicy: Local`(VM 한 대라 노드 간 분산이 없다) |
| 배포 | `deploy/app/overlays/local/kustomization.yaml` | api Deployment env 패치로 `AUTH_IP_LIMIT=1000`(k3d는 모든 요청이 같은 IP다) |
| 계약 | `openapi.json` | 스냅샷을 다시 만든다. `ERROR_429`는 `ErrorResponse` 스키마를 쓴다(콘솔 대조 테스트가 모든 4xx·5xx를 이 스키마로 본다). `/auth/trial`은 콘솔이 아직 부르지 않아 `apiExamples.ts`에 예시를 넣지 않는다(`ui-login-trial`이 넣는다) |
| 테스트 | `tests/test_auth_router.py` 등 라우터 테스트 다섯 개 | lifespan 없이 앱을 쓰므로 제한기 getter를 넉넉한 제한기로 덮어쓴다(공통 fixture로) |

- `SignupService`에 체험 로그인을 넣지 않고 `TrialService`로 나눈다. 토큰 발급(`TokenService`)과 `Tenant` 저장소를 함께 쓰는 곳은 이것뿐이고, `AuthService`에 `Tenant` 저장소를 붙이면 보호된 API 전체가 쿠버네티스 클라이언트를 끌어온다(`backend/CLAUDE.md` 현재 유저 의존성).
- 제한기는 `services/`의 순수 클래스다(외부 시스템 없음). 시계는 `Callable[[], float]`로 주입한다(`Clock`은 벽시계라 쓰지 않는다).

## 데이터 변경
- DB 스키마: 없음. 체험 계정은 `users`의 행 하나다.
- 쿠버네티스: 체험 계정의 개수 Quota 값만 다르다. CRD 변경 없음.
- 참고한 DB 규칙 파일: 없음(테이블·인덱스 변경 없음).

## 외부 의존성
- 새 패키지: 없음(`ipaddress`, `collections`는 표준 라이브러리).

## 테스트
| 대상 | 종류 | 보는 것 |
|---|---|---|
| `rate_limiter.py` | 단위 | 한도 직전 통과·초과 거절, 거절은 세지 않음, 창이 지나면 풀림, 다시 시도까지의 초(올림·최소 1), 키 상한과 정리, IPv6 /64 묶기 |
| `auth_settings.py` | 단위 | 기본값, 잘못된 값이면 기동 실패 |
| `user_service.py` | 단위 + 통합(PostgreSQL) | 없으면 만듦·있으면 그대로, 동시에 둘이 불러도 하나(통합, `backend/CLAUDE.md` 테스트 예외) |
| `trial_service.py` | 단위 | 만들었을 때만 `Tenant` ensure, ensure 실패는 200, 토큰의 `sub`가 `trial` |
| `auth_router.py` | 라우터 | 429와 `Retry-After`, 체험 로그인 200, 두 번째 체험 로그인은 `Tenant` ensure를 부르지 않음, 체험 이메일 로그인 401, IP 묶음이 셋을 합쳐 셈, 이메일 묶음은 IP가 달라도 걸림, 보호된 API는 제한을 세지 않음 |
| `tenant_manifests.py` | 단위 | `trial` 1, 그 밖 10 |
| 배포 매니페스트 | 정적(`test_deploy_manifests.py`) | API NetworkPolicy가 Traefik만 받음(한 `from` 항목에 두 셀렉터), `FORWARDED_ALLOW_IPS` 값, Dockerfile에 `*`가 없음, 로컬 overlay의 IP 한도 |

## 리스크 / 확인할 것
- **VM의 클라이언트 IP**: `externalTrafficPolicy: Local`을 넣은 뒤 실제 IP가 보이는지 VM에서 확인한다. 유저가 맥에서 실행한다(VM에 직접 접속하지 않는다).
  1. 맥에서 `curl -s -o /dev/null -w '%{http_code}\n' -X POST https://<도메인>/api/v1/auth/trial`을 21번 보내 마지막이 429인지 본다.
  2. 바로 휴대폰(LTE)에서 체험하기가 되는지 본다. 되면 IP가 나뉘어 있다. 429면 모두 같은 IP로 보이는 것이다.
  3. 같은 IP로 보이면 운영 IP 한도를 크게 올린다(`AUTH_IP_LIMIT=200`). 그래도 이메일 묶음이 비밀번호 대입을 막고, IP 묶음은 해시 풀 고갈의 상한으로 남는다. 원인(Traefik 앞단)은 공개 뒤로 미룬다.
- **NetworkPolicy가 막는 것**: 클러스터 안에서 API를 직접 부르는 곳은 없다(operator는 API를 부르지 않고, e2e·클러스터 테스트는 Ingress나 쿠버네티스 API로 간다). kubelet의 TCP probe는 NetworkPolicy와 상관없이 들어온다(유저 네임스페이스 노트북 probe와 같다). 로컬 k3d에 올려 콘솔 로그인과 노트북 Pod에서의 직접 호출 차단을 확인한다.
- **로컬 k3d의 IP**: k3d는 앞단 로드밸런서 컨테이너를 거쳐 모든 요청이 같은 IP로 보인다. e2e를 여러 번 돌리면 IP 한도에 걸릴 수 있어 로컬 overlay에서 `AUTH_IP_LIMIT`을 올린다.
- **콘솔의 429**: 이 PR의 백엔드만 보면 콘솔은 `auth_rate_limited`를 모르는 코드로 다룬다. 같은 PR의 `ui-login-trial`이 안내 문구를 넣는다.
