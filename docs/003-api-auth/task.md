# TASK: api-auth

경로는 모두 `backend/` 기준이다. 병렬 단계도 작업 확인을 받으며 하나씩 진행한다. 테스트 케이스는 `plan.md` "테스트" 표를 따른다. 작업마다 끝나면 독립 리뷰를 거친 뒤 작업 확인을 받는다. 이슈 트래커는 설정돼 있지 않아 연동하지 않는다.

## 실행 흐름
1. (순차) T1
2. (순차) T2
3. (병렬) T3, T4
4. (순차) T5
5. (순차) T6
6. (순차) T7

## 작업
- [ ] T1 [api-auth] 요청·응답·에러 스키마, 에러 항목, 검증 에러 매핑 — 선행: 없음
  - `schemas/auth_request.py`, `schemas/auth_response.py`, `schemas/user_response.py`, `schemas/error_response.py`(`UNKNOWN_ERROR_BODY` 포함)
  - `ErrorEnum`에 `USER_INVALID_EMAIL`, `USER_INVALID_PASSWORD`, `AUTH_INVALID_TOKEN` 추가
  - `core/exception/validation.py`: `VALIDATION_FIELD_ERRORS`, `error_for_validation`
  - 테스트: `tests/test_validation.py`(응답 example 검증은 T6에서 라우터 테스트와 함께 한다)
- [ ] T2 [api-auth] JWT 설정과 토큰 서비스 — 선행: T1
  - `uv add pyjwt`
  - `core/auth_settings.py`: `AuthSettings`, `load_auth_settings`
  - `services/token_service.py`: `issue`, `verify`(만료는 `Clock`과 직접 비교, `iat`·`exp` int 확인, `sub` 유저 ID 형식)
  - `tests/conftest.py`: autouse로 `JWT_SECRET_KEY` 설정
  - 테스트: `tests/test_auth_settings.py`, `tests/test_token_service.py`
- [ ] T3 [api-auth] auth 서비스 — 선행: T2
  - `services/auth_service.py`: `signup`, `login`, `current_user`, `me`
  - 테스트: `tests/test_auth_service.py`
- [ ] T4 [api-auth] 앱 기반: lifespan 설정 로드, 예외 핸들러, OpenAPI 422 제거 — 선행: T2
  - `main.py`: lifespan 맨 앞 `load_auth_settings()`, `RequestValidationError` 핸들러(로그 없음), 401에 `WWW-Authenticate: Bearer`, 500 핸들러가 `UNKNOWN_ERROR_BODY` 사용, `app.openapi = lambda: build_openapi(app)`
  - `core/openapi.py`: `build_openapi`
  - 테스트: `tests/test_main.py`에 키 없이 lifespan → `RuntimeError`이고 풀·Mongo 클라이언트를 만들지 않음. `tests/test_openapi.py`에 body가 있는 작은 앱으로 `build_openapi`가 422와 검증 에러 스키마를 지우는지. 검증 에러 핸들러·401 헤더는 라우터가 생기는 T5에서 HTTP로 확인한다
- [ ] T5 [api-auth] 의존성 조립과 라우터 연결, 에러 표 확인 — 선행: T3, T4
  - `core/dependencies.py`: `get_auth_settings`, `get_token_service`, `get_auth_service`, `bearer_scheme`, `get_current_user`, `CurrentUser`
  - `routers/auth_router.py`(가입·로그인), `routers/user_router.py`(내 정보), `main.py`에 `/api/v1`로 등록
  - 테스트: `tests/test_auth_router.py`(정상 흐름, SPEC 에러 표의 500을 뺀 모든 행의 상태·`code`, 401 헤더, 응답에 `password_hash` 없음), `tests/test_dependencies.py`에 조립
- [ ] T6 [api-auth] 문서·보안 확인 테스트 — 선행: T5
  - 테스트(`tests/test_auth_router.py`에 추가): 형식이 틀린 가입에서 응답·로그(`caplog`)에 비밀번호 없음, 요청 example을 실제로 보내 정상 응답, 응답 example이 schema로 검증됨, 실제 앱 OpenAPI에 422 없음·Bearer 스킴 있음
  - 테스트(`tests/test_main.py`에 추가): 전역 500 대표 테스트
- [ ] T7 [api-auth] 통합 테스트와 문서 — 선행: T6
  - 테스트: `tests/integration/test_auth_api.py`(실제 MongoDB + lifespan: 가입 → 로그인 → 내 정보, 대소문자만 다른 재가입 400)
  - 루트 `README.md`: API 표, 환경 변수 표(`JWT_SECRET_KEY`, `JWT_EXPIRE_MINUTES`)
  - `backend/CLAUDE.md` "고유 모듈": 새 모듈과 `CurrentUser` 레이어 예외
  - `/redoc`에서 example이 실제 값으로 보이는지 확인
  - `docs/design-notes.md`: 설계 고민(만료 검증 기준 시각과 PyJWT, 검증 에러에 비밀번호 원문이 실리는 문제, 422 제거)과 맨 위 "이력서 요약"
  - `docs/roadmap.md`: `api-auth` 완료 표시
