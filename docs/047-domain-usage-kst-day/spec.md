# Domain: usage-kst-day
- **설명**: 사용량의 날짜·달 경계를 UTC에서 한국 시간(Asia/Seoul)으로 바꾼다. 일 집계(operator, `docs/017-component-billing-daily/spec.md`)가 구간을 한국 자정에서 자르고, 사용량 API(`docs/018-api-usage/spec.md`)가 한국 달로 조회한다. 저장 시각과 응답 시각은 그대로 UTC다.

## 사용량 시간대
| 항목 | 값 | 근거 |
|---|---|---|
| 상수 | `USAGE_TIME_ZONE = "Asia/Seoul"`, 코드 한 곳(`models/daily_usage_models.py`) | 집계와 조회가 같은 값을 써야 한다 |
| 다루는 법 | `zoneinfo.ZoneInfo(USAGE_TIME_ZONE)`. 고정 `+09:00`을 쓰지 않는다 | 이름이 근거라 읽는 사람이 바로 안다. 운영 이미지(`python:3.11-slim`)에 시간대 자료가 있음을 확인했다 |
| 바꾸는 것 | 날짜 자르기, 다시 계산할 날짜 범위, 범위에 걸친 구간 조회의 자정, "이번 달" | 날짜·달을 정하는 곳 전부 |
| 그대로인 것 | `usage_segments`·`daily_usage`의 시각 컬럼과 API 응답 시각(UTC 밀리초), 테이블 구조, 금액 계산 | `CLAUDE.md` "시각" |

- 한국은 일광 절약 시간이 없어 하루는 언제나 24시간이다. 그래도 자정은 "그 날짜의 0시(Asia/Seoul)"로 만들고 더하기 24시간으로 만들지 않는다.
- 유저별 시간대는 없다. 서비스 전체가 이 값 하나다.

## 모델

### `daily_usage` (변경 없음, 뜻만 바뀜)
| 컬럼 | 바뀐 뜻 |
|---|---|
| `usage_date` | 한국 날짜 |

### `daily_usage_basis` (새 테이블)
일 집계가 어느 시간대로 만들어졌는지 남긴다. 다시 집계를 operator가 스스로 판단하는 근거다(아래 "다시 집계").

| 컬럼 | 타입 | 설명 |
|---|---|---|
| `id` | `SMALLINT` PK, `CHECK (id = 1)` | 행은 하나뿐이다 |
| `time_zone` | `VARCHAR(64)` NOT NULL | 지금 `daily_usage`를 만든 시간대 이름 |
| `updated_at` | `TIMESTAMPTZ` NOT NULL | 마지막으로 다시 집계를 시작한 DB 시각(밀리초). 기록용 |

- 마이그레이션은 빈 테이블만 만든다. 행이 없으면 "UTC로 만든 집계"로 본다.

## 비즈니스 규칙

### 날짜 자르기
- 구간 `[시작, 끝)`을 한국 자정에서 자른다. 조각의 날짜는 조각 시작 시각을 한국 시간으로 바꾼 날짜다.
- 다른 규칙(끝에서 1밀리초 뺀 시각이 마지막 날짜, 길이 0 이하 구간은 날짜 없음, 정수 계산)은 017 그대로다.

### 다시 집계 (배포 때 한 번)
- **언제**: 집계 배치마다 집계 잠금을 얻은 직후, `daily_usage_basis.time_zone`이 `USAGE_TIME_ZONE`과 다르면(행이 없음 포함) 같은 트랜잭션에서 한다.
- **무엇을**
  1. `daily_usage` 행을 모두 지운다.
  2. 닫힌 구간의 `aggregated_at`을 모두 null로 되돌린다.
  3. `daily_usage_basis`를 `USAGE_TIME_ZONE`으로 upsert한다.
  4. 그대로 이 배치의 집계를 이어 간다. 이후 배치들이 017의 순서대로 모든 구간을 다시 반영한다.
- **시간 제한**: 다시 집계하는 트랜잭션만 문장 시간 제한을 5분으로 올린다(`SET LOCAL`). 1·2는 배치로 나뉘지 않는 전체 문장이라 운영 기본값(5초)에 걸리면 매 주기 같은 실패를 되풀이한다. 끝없이 두지는 않는다(멈춘 문장이 집계 잠금을 계속 쥐지 않게).
- **operator가 하는 이유**: 마이그레이션은 API Pod의 initContainer가 돌리고 operator는 따로 바뀐다. 마이그레이션에서 지우면, 아직 떠 있는 옛 operator가 다음 주기에 UTC로 다시 집계하고 반영 표시까지 해 버린다. 새 operator는 옛 operator가 끝난 뒤에 뜨므로(`Recreate`), 새 코드가 스스로 판단하면 순서와 상관없이 한국 날짜로 끝난다.
- **멱등**: 다시 집계가 끝나면 기준 값이 같아 다시 하지 않는다. 중간에 실패하면 트랜잭션이 되돌려져 다음 배치에서 처음부터 한다. 사용 구간(원본)은 건드리지 않으므로 몇 번 해도 결과가 같다.
- **그동안 보이는 것**: 지운 뒤 마지막 배치가 커밋될 때까지(operator 시작 직후, 구간 수에 비례해 짧다) 사용량 API는 일부 또는 빈 값을 보인다. 받아들인다.
- **되돌릴 때**: 옛 이미지로 바로 되돌리면 두 가지가 깨진다. 옛 API의 initContainer는 모르는 DB 리비전에서 시작하지 못하고, 기준 행이 `Asia/Seoul`로 남아 다시 올릴 때 다시 집계가 일어나지 않는다. 순서는 아래와 같다(`docs/deploy.md`에 적는다).
  1. operator를 0으로 줄인다.
  2. 새 이미지로 `alembic downgrade -1`을 돌려 기준 테이블을 없앤다.
  3. `daily_usage` 비우기와 `aggregated_at` null 되돌리기를 한 트랜잭션에서 한다(017 운영 규칙).
  4. 옛 이미지를 배포한다. 옛 operator가 UTC로 다시 집계한다.
- **합계**: 사용 구간을 자르는 위치만 바뀌고 조각마다 `단가 × ms`라, workspace마다 전체 기간의 `usage_ms`·`price_ms` 합은 정확히 같다. 달마다의 합은 바뀐다. 다음 달 1일 한국 0~9시(UTC로는 전달 마지막 날 15~24시)의 사용이 전달에서 다음 달로 옮겨 간다.

### 사용량 조회
- `month`가 없으면 `Clock`의 지금 시각을 한국 시간으로 바꾼 달이다.
- 달의 날짜 범위(첫날~마지막 날)는 지금처럼 `daily_usage.usage_date`로 고른다. 날짜가 한국 날짜이므로 한국 달이다.
- 응답 형식은 그대로다. `days[].date`·`workspaces[].first_date`·`last_date`가 한국 날짜가 된다(API 문서 설명을 고친다).

## 비즈니스 로직
- **`split_by_day(started_at, end_at, unit_price)`**(이름에서 `utc`를 뺀다), **`span_dates`**, **`recompute_range`**: 날짜를 한국 시간으로 정한다.
- **`DailyUsageRepository.aggregate_batch`**: 잠금 직후 기준을 확인하고 다르면 위 "다시 집계"를 한다. 범위 조회의 자정(`_midnight`)은 한국 자정이다. 결과 `DailyUsageBatch`에 `rebuilt: bool`을 더해(`plus`는 OR로 합친다) 서비스가 INFO 로그 한 줄을 남긴다.
- **`UsageService.get_month`**: 기본 달을 한국 달로.

## 에러 케이스
| 상황 | 처리 |
|---|---|
| 시간대 자료가 없어 `ZoneInfo` 생성 실패 | 모듈을 읽을 때 실패해 operator·API가 시작하지 않는다(조용히 UTC로 돌아가지 않는다) |
| 다시 집계 중 DB 오류 | 017 "에러/재시도 처리" 그대로. 트랜잭션이 되돌려져 다음 주기에 다시 한다. 문장 시간 제한은 이 트랜잭션만 5분이다 |

## 의존 리소스
- PostgreSQL `daily_usage`, `usage_segments`, 새 `daily_usage_basis`(Alembic 마이그레이션)
- 표준 라이브러리 `zoneinfo`

## 함께 고칠 것
- **API 문서·주석의 "UTC 날짜·달"**: `routers/usage_router.py`, `schemas/usage_request.py`, `schemas/usage_response.py`, `models/db_tables.py`, `usage_service.py`, `daily_usage_repository.py`, `daily_usage_models.py`. OpenAPI 스냅샷을 다시 만든다.
- **017·018 spec**: 본문의 "UTC 날짜·달"은 고치지 않고, 맨 위에 "날짜·달 경계는 047에서 한국 시간으로 바뀌었다" 한 줄을 단다(기능 문서는 그때의 기록이다).
- **통합 테스트 fixture**: 테이블을 비울 때 `daily_usage_basis`도 비우고 기준 행(`USAGE_TIME_ZONE`)을 넣어 둔다. 다시 집계 테스트만 그 행을 지운다. 아니면 모든 집계 테스트의 첫 배치가 다시 집계를 한다.
- 기존 테스트의 UTC 경계 단언(`test_usage_service` 등)은 한국 경계로 바꾼다.

## 다른 기능에 넘기는 규칙
- 콘솔은 API의 날짜를 한국 날짜로 받고, "이번 달"도 한국 달로 정한다(`docs/048-ui-kst-display/spec.md`).
- `CLAUDE.md` "과금"의 일 집계는 한국 날짜(Asia/Seoul) 경계다. "시각"에 "날짜·달의 경계는 한국 시간"을 더한다.

## 테스트 범위
| 대상 | 방식 |
|---|---|
| 한국 자정(UTC 15:00)에서 자르기, 한국 날짜 0~9시의 사용이 그 날짜에 들어감, 월 경계(1일 00:30 KST = 전날 UTC) | 단위(순수 함수) |
| 기준 없음 → 행 지움·표시 해제·기준 기록 후 한국 날짜로 다시 만듦, 두 번째 배치는 다시 하지 않음 | 통합(실제 PostgreSQL) |
| 작은 배치 크기에서 닫힌 구간이 여러 배치에 걸치고 열린 구간이 섞여도 다시 집계 결과가 처음부터 만든 결과(017 시나리오의 `rebuild`)와 같음. workspace마다 전체 `usage_ms`·`price_ms` 합이 다시 집계 전과 같음 | 통합 |
| 다시 집계 첫 배치가 지운 뒤 실패하면 행·표시·기준이 모두 그대로 | 통합 |
| 기본 달이 한국 달(UTC 말일 15:00 직후 = 한국 다음 달 1일) | 단위(서비스, 고정 `Clock`) |
| 마이그레이션 upgrade·downgrade | 통합(기존 마이그레이션 테스트 방식) |
