# TASK: api-usage

## 실행 흐름
1. (병렬) T1, T2
2. (순차) T3
3. (순차) T4
4. (순차) T5

- 새 `ErrorEnum`이 없어 스택 기본 순서의 에러 작업은 없다.
- 병렬 묶음은 서로의 코드를 쓰지 않는다는 뜻이다. 진행은 하나씩 한다(작업 확인).
- 작업마다 끝나면 `uv run ruff check .`, `uv run ruff format .`, `uv run pytest`, `uv run pytest -m integration`이 통과해야 한다.
- 이슈 트래커가 설정돼 있지 않아 이슈는 만들지 않는다.

## 작업
- [x] T1 [api-usage] 요청·응답 타입: `schemas/usage_request.py`(`UsageMonthQuery`, 연도 `0000`을 뺀 정규식, `openapi_examples`), `schemas/usage_response.py`(`UsageTotal`·`UsageDay`·`UsageWorkspace`·`UsageResponse`, 응답 example 상수). 테스트 `test_usage_schemas.py`: 정규식 경계(`0001-01`·`9999-12` 통과, `0000-01`·`2026-1`·`2026-13`·`2026-00`·빈 문자열·비ASCII 숫자 `2०२६-12` 거절), 응답 example이 schema로 검증됨, `amount`가 JSON에서 `"250.00"` 문자열 — 선행: 없음
- [x] T2 [api-usage] repository: `daily_usage_repository.py`의 `list_for_owner(owner_id, first_day, last_day)`. 통합 테스트(`integration/test_daily_usage_repository.py`): 다른 유저 행 제외, 달 경계(전달 마지막 날·다음 달 첫날 제외, 첫날·마지막 날 포함), 행 없음 — 선행: 없음
- [x] T3 [api-usage] service: `services/usage_summary.py`(`month_bounds`, `to_amount`, `summarize_month`), `services/usage_service.py`(`UsageService.get_month`). 테스트 `test_usage_summary.py`(0 채우기 28·29·30·31일, 여러 workspace 합, 같은 이름·다른 uid와 첫·마지막 날짜, `workspaces` 순서, 정수 합 뒤 한 번만 반올림(일별 합·workspace별 합이 월 합계와 다른 예), 응답 `month`를 연·월로 다시 만듦, `ROUND_HALF_UP` 경계, 금액이 항상 두 자리(0원 `"0.00"`, 딱 떨어지는 `"100.00"`. 스키마는 받은 `Decimal`을 그대로 내므로 `to_amount`가 지킨다), 행 없음, `9999-12` 경계)와 `test_usage_service.py`(기본 달이 `Clock`의 UTC 달: 달 마지막 날 23:59:59.999와 다음 날 00:00, 저장소에 넘기는 인자. 가짜 저장소는 이 파일 안에 둔다) — 선행: T1(가짜 저장소를 쓰므로 T2 코드는 필요 없다. 진행은 T2 뒤)
- [x] T4 [api-usage] router 연결: `routers/usage_router.py`, `core/dependencies.py`(`get_daily_usage_repository`, `get_usage_service`), `main.py`. 테스트 `test_usage_router.py`(200 형태, 400, 401, 토큰 없이 틀린 `month`도 401, 반복 쿼리는 마지막 값, OpenAPI에 200·400·401·500만 있고 `amount`가 `string`), `test_dependencies.py`(`get_usage_service`가 `UsageService(DailyUsageRepository(엔진), SystemClock)`를 조립), 통합 `integration/test_usage_api.py`(가입 → 구간 넣기 → `aggregate_all` → API 값, 다른 유저 값 섞이지 않음). `/docs`·`/redoc` 직접 확인 — 선행: T3
- [x] T5 [api-usage] 문서: `README.md` API 표, `backend/CLAUDE.md` 고유 모듈(새 모듈 둘, 저장소 줄), `docs/design-notes.md`와 "한눈에 보기", `docs/roadmap.md` 현재 상태, `docs/overview.md` 6단계 행 확인, `implement.md` 완료 체크리스트 — 선행: T4
