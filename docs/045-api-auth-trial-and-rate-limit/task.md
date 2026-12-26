# TASK: api-auth-trial-and-rate-limit

## 실행 흐름
1. (병렬) T1, T2, T3
2. (순차) T4
3. (순차) T5
4. (순차) T6

병렬 단계도 작업 확인은 하나씩 받는다.

## 작업
- [x] T1 [api-auth-trial-and-rate-limit] 시도 제한기와 설정: `services/rate_limiter.py`(창·상한·IPv6 /64), `core/auth_settings.py`의 `RateLimitSettings` + 단위 테스트 — 선행: 없음
- [x] T2 [api-auth-trial-and-rate-limit] 에러 항목: `AUTH_RATE_LIMITED`(429), `RateLimitedError`, 처리기의 `Retry-After`, `ERROR_429` + 테스트 — 선행: 없음
- [x] T3 [api-auth-trial-and-rate-limit] 체험 계정 보장: `TRIAL_USER_ID`·`TRIAL_EMAIL`, `UserService.ensure_trial_user` + 단위 테스트 + 동시 생성 통합 테스트(PostgreSQL), 개수 Quota를 `trial`이면 1로 + 테스트 — 선행: 없음
- [x] T4 [api-auth-trial-and-rate-limit] 서비스와 라우터 연결 (리뷰): `TrialService`, `AuthService.login`의 이메일 제한, 의존성·lifespan, `POST /auth/trial`과 세 API의 IP 제한, 라우터 테스트(기존 라우터 테스트 다섯 개의 제한기 덮어쓰기 포함), OpenAPI 스냅샷과 콘솔 대조 테스트 — 선행: T1, T2, T3
- [x] T5 [api-auth-trial-and-rate-limit] 배포 (리뷰): Dockerfile의 `*` 삭제, `FORWARDED_ALLOW_IPS`, API NetworkPolicy, Traefik `externalTrafficPolicy: Local`, 로컬 overlay의 높은 IP 한도, 매니페스트 정적 테스트. 로컬 k3d에 올려 콘솔 로그인·체험 로그인과 노트북 Pod의 직접 호출 차단을 확인 — 선행: T4
- [x] T6 [api-auth-trial-and-rate-limit] 문서: `docs/getting-started.md`(API 표·환경 변수), `docs/deploy.md`(VM IP 확인 절차), `backend/CLAUDE.md` 고유 모듈, `docs/design-notes.md`, 로드맵 — 선행: T5

- `CLAUDE.md` 요구사항 변경(429, 체험 계정, 유저 ID 예외, 개수 한도 예외)은 IMPLEMENT 시작 전 문서 커밋에 넣는다.
- 위험한 작업: T4(인증), T5(외부 노출·권한). 끝나면 독립 리뷰를 받는다.
