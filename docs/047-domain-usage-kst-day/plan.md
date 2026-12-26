# PLAN: domain-usage-kst-day

## 변경 파일
경로는 `backend/` 기준이다.

| 레이어 | 파일 | 바뀌는 것 |
|---|---|---|
| models | `src/models/daily_usage_models.py` | `USAGE_TIME_ZONE = "Asia/Seoul"`과 `USAGE_ZONE = ZoneInfo(...)`(모듈을 읽을 때 만든다. 없으면 시작 실패). `_local_date(value)`(aware 시각 → 한국 날짜), `day_start(day)`(그 한국 날짜 0시, aware). `split_by_utc_day` → `split_by_day`, `span_dates`·`recompute_range`가 한국 날짜를 쓴다. 자르기는 커서를 UTC로 두고 날짜만 한국 시간으로 얻는다(같은 tzinfo끼리의 뺄셈은 벽시계 계산이라 피한다). 모델의 `_midnight`는 지운다. `DailyUsageBatch`에 `rebuilt: bool = False`, `plus`는 OR |
| models | `src/models/db_tables.py` | `daily_usage_basis` 테이블(`id` SMALLINT PK + CHECK `id = 1`, `time_zone` VARCHAR(64), `updated_at` TIMESTAMPTZ). `usage_date` 주석을 한국 날짜로 |
| migrations | `migrations/versions/0004_create_daily_usage_basis.py` | 빈 테이블 생성, downgrade는 삭제 |
| repository | `src/repository/daily_usage_repository.py` | (T1) `_midnight`을 모델의 `day_start`로 바꾼다. 모델과 같은 커밋이어야 범위 조회가 한국 0~9시 구간을 빠뜨리지 않는다. (T2) `_ensure_basis(connection) -> bool`: 기준을 읽어 다르면 `DELETE FROM daily_usage`, 닫힌 구간 `aggregated_at = NULL`, 기준 upsert(`updated_at = date_trunc('milliseconds', clock_timestamp())`)하고 True. `aggregate_batch`가 잠금 직후 부르고 결과를 `rebuilt`에 싣는다 |
| services | `src/services/daily_usage_service.py` | 변경 없음(`plus`가 OR로 모은다) |
| operators | `src/operators/billing_handlers.py` | 결과가 `rebuilt`이면 INFO "일 집계를 {시간대} 날짜로 다시 만들었다" 한 줄. 지금의 "반영한 것이 있을 때만" 분기와 따로 둔다(구간이 없어도 다시 집계는 일어난다) |
| services | `src/services/usage_service.py` | 기본 달: `self._clock.now().astimezone(USAGE_ZONE)` |
| schemas·routers | `src/schemas/usage_request.py`, `usage_response.py`, `src/routers/usage_router.py` | 설명의 "UTC" → "한국 시간(Asia/Seoul)". 스냅샷 다시 만들기 |
| 주석 | 위 파일들의 docstring | "UTC 날짜·달" → "한국 날짜·달" |

- 시간대 상수는 `models/daily_usage_models.py` 한 곳이다. `usage_service`·저장소는 여기서 가져온다(`CLAUDE.md` "시각": 백엔드에 한 곳).
- 날짜 계산은 `astimezone(USAGE_ZONE).date()`와 `datetime.combine(day, time(), tzinfo=USAGE_ZONE)`로 한다. 다음 자정은 `day_start(day + 1일)`이다(24시간 더하기가 아니다).

## 데이터 변경
- **새 테이블** `daily_usage_basis`(Alembic `0004`). 빈 채로 만든다. 행이 없으면 UTC 집계로 보고 operator가 다시 집계한다.
- **기존 데이터**: `daily_usage` 행은 operator의 첫 집계에서 지워지고 한국 날짜로 다시 만들어진다. `usage_segments`는 `aggregated_at`만 null로 돌아간다(원본 시각·금액은 그대로).
- 참고한 DB 규칙 파일: `.claude/stacks/fastapi.md`의 데이터 변경 항목, `docs/017-component-billing-daily/spec.md` 운영 규칙.

## 외부 의존성
- 표준 라이브러리 `zoneinfo`. 새 패키지 없음. 운영 이미지 `python:3.11-slim`에서 `ZoneInfo("Asia/Seoul")`이 되는 것을 확인했다. macOS·GitHub Actions(ubuntu)도 시스템 자료가 있다.

## 테스트
| 대상 | 보는 것 |
|---|---|
| `test_daily_usage_models.py` | 한국 자정(UTC 15:00) 자르기, 한국 1일 00:30(UTC 전날 15:30)이 1일, 끝이 한국 자정 정각이면 다음 날짜 없음, `recompute_range`가 한국 날짜, `plus`의 `rebuilt` OR. 기존 UTC 경계 단언("KST 09:00 = UTC 자정" 등)은 한국 경계로 바꾼다 |
| 기존 `tests/integration/test_daily_usage_repository.py` (T1) | 자정을 걸치는 테스트(`test_splits_segment_across_midnight` 등 UTC 15시 이후를 쓰는 것)를 한국 날짜로 고친다. `test_uses_utc_dates_regardless_of_session_timezone`은 연결 시간대를 `America/New_York`로 두고 한국 날짜를 단언하게 바꾼다 |
| `tests/integration/test_daily_usage_repository.py` | 기준 없음 → 첫 배치가 지우고 다시 만듦(`rebuilt` True), 다음 배치·다음 집계는 `rebuilt` False. 작은 배치 크기(1)에서 닫힌·열린 구간이 섞여도 결과가 `rebuild`와 같음. UTC 기준 `daily_usage` 행을 손으로 넣고 기준 행을 지운 뒤 다시 집계하면, workspace마다 `usage_ms`·`price_ms` 합이 구간에서 직접 계산한 `Σ ms`·`Σ 단가 × ms`와 같음. 첫 배치가 지운 뒤 예외면 행·표시·기준이 그대로(`monkeypatch`로 `_select_targets`가 예외를 내게 한다) |
| `tests/integration/conftest.py` | TRUNCATE에 `daily_usage_basis`를 더하고 기준 행(`USAGE_TIME_ZONE`)을 넣는다. 다시 집계 테스트만 지운다 |
| `tests/integration/test_migrations.py` | `daily_usage_basis` 제약(PK, CHECK), downgrade·upgrade |
| `test_usage_service.py` | 기본 달: UTC 11/30 14:59:59.999 → 11월, 15:00 → 12월 |
| `test_billing_handlers.py` | `rebuilt`이면 INFO 한 줄. 반영한 구간이 없어도 남는다 |
| 계약 | OpenAPI 스냅샷 재생성, 콘솔 `npm test` |

## 리스크 / 확인할 것
- **돈·데이터를 바꾸는 작업**이라 T2 뒤에 독립 리뷰를 받는다.
- 로컬 k3d에서 확인한다: UTC로 쌓인 일 집계가 있는 상태에서 새 이미지를 올려, operator 로그의 "다시 만들었다" 한 줄과 사용량 API의 한국 날짜, workspace별 합계가 같음을 본다.
- 되돌리기 절차(spec "되돌릴 때")를 `docs/deploy.md`에 적는다.
