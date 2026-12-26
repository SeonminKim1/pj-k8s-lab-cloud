# IMPLEMENT: api-auth-trial-and-rate-limit

## 진행 기록
- ▶ 1단계 T1·T2·T3 — 서로 의존하지 않아 하나씩 확인받으며 진행했다.
- ✔ T1 완료 — `services/rate_limiter.py`(sliding window, 키 1만 개 상한, IPv6 /64, IPv4가 섞인 IPv6는 IPv4로), `RateLimitSettings`. 테스트 22개 추가.
- ✔ T2 완료 — `AUTH_RATE_LIMITED`(429), `RateLimitedError`, 처리기의 `Retry-After`, `ERROR_429`.
- ✔ T3 완료 — `UserService.ensure_trial_user`(고정 ID, 충돌하면 다시 조회), `max_workspaces_for`. 실제 DB 동시 생성 10건에서 행 하나.
- ■ 1단계 완료 — 다음: T4.
- ✔ T4 완료 — `TrialService`, `POST /auth/trial`, 세 API의 IP 의존성, 로그인 전용 `get_login_service`, OpenAPI 스냅샷. 독립 리뷰: 고칠 것 없음. 리뷰 제안으로 IP 의존성이 async인지 보는 테스트, `limits` fixture 정리, 주소 없는 요청의 키 설명을 더했다. 리뷰어가 변이 확인 중 `dependencies.py` 변경을 지웠다가 되살렸고, 다시 확인해 온전했다.
- ✔ T5 완료 — Dockerfile의 `*` 삭제, `FORWARDED_ALLOW_IPS`, API NetworkPolicy, Traefik `externalTrafficPolicy: Local`, 로컬 IP 한도 1000. 로컬 k3d에서 확인(아래 "직접 확인"). 독립 리뷰: 고칠 것 없음. 제안으로 Pod 대역 주석을 더했다.
- ✔ T6 완료 — getting-started(API 표·환경 변수), deploy(VM IP 확인 절차), backend/CLAUDE.md 고유 모듈, design-notes 45.

- ✔ 코드 리뷰 반영(PR 전 `/code-review`)
  - 표가 차면 가장 먼저 들어온 키를 지워, 새 키로 표를 채우면 피해자 이메일의 제한이 풀렸다. 키를 마지막 시도 순서로 두고 한도에 걸린 키는 지우지 않게 했다. 지울 키가 없으면 새 키를 거절한다.
  - 지울 키를 찾을 때 표 전체(1만 개)를 훑던 것을 앞의 16개로 묶었다.
  - 한도에 최댓값 1000을 두고, 보관할 시각 수(키 × 한도)가 20만을 넘지 않게 키 상한을 한도에 맞췄다.
  - 유저 ID 설명에 체험 계정 `trial`을 적고 OpenAPI 스냅샷을 다시 만들었다.
  - 옛 동작(한도에 걸린 키도 지움)으로 되돌리면 테스트 3개가 실패한다.

## 직접 확인 (로컬 k3d `k8s-lab-app`)
| 확인 | 결과 |
|---|---|
| Ingress로 체험 로그인 → 내 정보 | 200, `id: trial`, `email: trial@k8slab.invalid` |
| 밖에서 `X-Forwarded-For: 6.6.6.6` | API 로그의 주소는 `10.42.0.1`(k3d는 모두 같은 주소) |
| `user-trial`·`default` Pod에서 API 직접 호출 | 막힘. 정책을 지우면 닿음(대조) |
| 체험 계정 workspace 두 개 | 첫째 Running·노트북 302, 둘째 `workspace_limit_exceeded` |
| `npm run e2e` | 2개 통과 |

## spec과 달라진 점
- IPv4가 섞인 IPv6 주소(`::ffff:1.2.3.4`)는 IPv4로 센다. /64로 묶으면 모든 IPv4가 한 키가 된다. spec "시도 제한" 표에 반영하지 않은 세부라 여기에만 둔다.
- 키 상한의 정리 규칙을 코드 리뷰 뒤 바꿨다(spec "메모리 상한"에 반영).
- OpenAPI에서 체험 로그인에도 400이 적힌다. 라우터 공통 문서(`ERROR_400`)라 엔드포인트에서 뺄 수 없다. 실제로는 나지 않는다.

## 완료 체크리스트
- [x] `uv run ruff check .`, `uv run ruff format .` 통과
- [x] 레이어 규칙·에러 표현 준수(제한기·체험 로그인은 `services/`, 429는 `MyApiError` 하위 클래스)
- [x] spec의 정상·에러 케이스를 로컬 k3d와 라우터 테스트로 확인
- [x] `uv run pytest` 1273개, `-m integration` 78개, 콘솔 `npm test` 통과
- [x] `/docs`·스냅샷에서 세 API의 429 example과 `Retry-After` 헤더 확인(`test_openapi`)
- [x] 틀려진 문서를 고침: `CLAUDE.md`(문서 커밋), `docs/getting-started.md`, `docs/deploy.md`, `backend/CLAUDE.md`, `docs/design-notes.md`
- [x] task.md 체크리스트 모두 완료

## 메모
- VM에서 방문자 IP가 나뉘는지는 배포 뒤 `docs/deploy.md` "4. 확인"으로 본다. 모두 같은 IP면 `AUTH_IP_LIMIT=200`.
- 로컬 빌드 때 Docker 자격 증명 도우미(`docker-credential-desktop`)가 멈춰, 빈 설정(`DOCKER_CONFIG=/tmp/dockercfg`)으로 빌드했다. 공개 이미지만 받아 결과는 같다.
- 로드맵 체크는 같은 PR의 `ui-login-trial`을 마친 뒤 한다.
