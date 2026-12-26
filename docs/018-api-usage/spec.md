# SPEC: api-usage

> 달·날짜 경계는 `docs/047-domain-usage-kst-day/spec.md`에서 한국 시간(Asia/Seoul)으로 바뀌었다. 이 문서의 "UTC 달·날짜"는 그때의 기록이다.

로그인한 유저가 한 달(UTC)의 자기 사용량을 조회하는 API 하나다. `daily_usage`만 읽고, 원 단위 변환과 반올림은 응답을 만들 때 한 번만 한다(`docs/017-component-billing-daily/spec.md` "다른 기능에 넘기는 규칙").

## API: 사용량 조회
- **Method & Path**: `GET /api/v1/usage`
- **설명**: 고른 달의 일별 합계, workspace별 합계, 월 합계를 돌려준다. 달을 고르지 않으면 이번 달(UTC)이다.

### Request
| 필드 | 타입 | 위치 | 필수 | 기본값 |
|---|---|---|---|---|
| `Authorization` | `Bearer <access_token>` | header | 예 | |
| `month` | 문자열 `YYYY-MM` | query | 아니오 | 요청 시각(`Clock`)의 UTC 달 |

- `month` 형식: ASCII 숫자만, 연 4자리(`0001`~`9999`), 월 `01`~`12`. 정규식은 plan에 둔다(`\d`는 유니코드 숫자도 받아 `[0-9]`만 쓴다).
- 미래의 달, 가입 전의 달도 받는다. 값이 모두 0인 응답이 된다(거절할 이유가 없고, 콘솔의 달 이동이 단순해진다).
- 반복하면 마지막 값, 정의되지 않은 쿼리는 무시한다(`docs/010-api-workspace/spec.md` 목록과 같다).

### Response `200`
```json
{
  "month": "2026-12",
  "total": {"usage_ms": 9000000, "amount": "250.00"},
  "days": [
    {"date": "2026-12-01", "usage_ms": 0, "amount": "0.00"},
    {"date": "2026-12-02", "usage_ms": 5400000, "amount": "150.00"}
  ],
  "workspaces": [
    {"name": "ml-practice", "first_date": "2026-12-02", "last_date": "2026-12-03", "usage_ms": 9000000, "amount": "250.00"}
  ]
}
```

| 필드 | 타입 | 설명 |
|---|---|---|
| `month` | 문자열 `YYYY-MM` | 조회한 달 |
| `total` | 객체 | 그 달 전체: `usage_ms`, `amount` |
| `days` | 배열 | 그 달의 **모든** 날짜(28~31개), 날짜 오름차순. 안 쓴 날은 0. 각 항목: `date`(`YYYY-MM-DD`), `usage_ms`, `amount`. 자기 모든 workspace의 합 |
| `workspaces` | 배열 | 그 달에 쓴 workspace마다 한 항목. 안 쓴 달이면 빈 배열. 각 항목: `name`, `first_date`, `last_date`(그 달에 사용량이 있는 첫·마지막 날짜), `usage_ms`, `amount` |
| `usage_ms` | 정수 | 사용 시간(밀리초) |
| `amount` | 문자열 | 원 단위 금액. 소수 둘째 자리까지 항상 두 자리(`"0.00"`) |

- **금액은 문자열이다**: JSON 숫자는 받는 쪽에서 float로 읽혀 `CLAUDE.md` "과금"의 float 금지가 응답 밖에서 깨진다. `Decimal` 그대로 싣는다.
- **workspace 구분은 uid로, 표시는 이름과 날짜로**: 지우고 같은 이름으로 다시 만든 workspace는 CR uid가 달라 다른 항목이다. uid는 응답에 싣지 않는다(workspace 응답에 내부 필드를 싣지 않는 규칙). 같은 이름의 두 항목은 `first_date`·`last_date`로 구분한다.
- **`workspaces` 순서**: 금액 원본(`price_ms`) 내림차순 → `first_date` 오름차순 → `name` 오름차순 → uid 오름차순. 마지막 uid는 순서를 결정적으로 만드는 용도다.
- 응답 필드명은 기존 응답처럼 snake_case다.

### 비즈니스 로직 단계
1. 달(연·월 정수)을 정한다. `month`가 없으면 `Clock`의 현재 UTC 시각으로 정한다. 응답 `month`는 입력 문자열이 아니라 정한 연·월로 다시 만든다(`YYYY-MM`).
2. 그 달의 첫날·마지막 날을 구한다. 다음 달 1일을 쓰지 않는다(`9999-12`에서 넘친다).
3. `daily_usage`에서 `owner_id = 유저 ID AND usage_date BETWEEN 첫날 AND 마지막 날`인 행을 읽는다(인덱스 `ix_daily_usage_owner_id_usage_date`). 문장 하나라 집계가 쓰는 중이어도 한 시점의 값을 본다.
4. 행으로 합계를 만든다(순수 함수).
   - 일별: 날짜마다 `usage_ms`·`price_ms`를 정수로 더한다. 행이 없는 날짜는 0이다.
   - workspace별: uid마다 정수로 더하고, 그 uid 행의 최소·최대 날짜를 `first_date`·`last_date`로 둔다. 이름은 그 uid 행의 `workspace_name`이다(CR 이름은 바뀌지 않는다).
   - 월: 모든 행을 정수로 더한다.
5. 금액을 바꾼다: `Decimal(price_ms) / 3_600_000`을 `Decimal("0.01")`로 `ROUND_HALF_UP` 반올림한다. 합계마다 정수 합을 먼저 구한 뒤 한 번만 바꾼다. 반올림한 금액끼리 더하지 않는다.

- **반올림 차이**: 일별 `amount`의 합, workspace별 `amount`의 합은 각각 `total.amount`와 1원 미만으로 다를 수 있다(PRD "규칙"). `usage_ms`는 정수라 항상 맞는다.
- **017의 "일별 금액은 행마다"**: 이 API의 일별 항목은 (workspace, 날짜) 행이 아니라 날짜마다 정수로 먼저 더한 값이다. "정수 합 뒤 한 번만 반올림" 원칙을 날짜 합에 적용한 것이다.
- **Decimal 정밀도**: `price_ms`는 BIGINT(최대 19자리)이고 기본 컨텍스트 정밀도는 28자리라, 나눗셈과 반올림이 정확하다.
- **잠정 값**: 실행 중인 workspace가 걸친 날짜와 그것이 든 합계는 최대 "반영 주기 + 집계 주기"만큼 늦고 다음 집계에서 바뀐다. 날짜별로 표시하지 않고 OpenAPI 설명에 적는다(PRD "범위 제외").
- **행 수**: 동시 workspace는 10개지만 지우고 다시 만들면 늘어난다. 행 수는 (그 달에 쓴 workspace, 날짜) 쌍 수가 상한이고, 페이지 없이 한 번에 읽는다.

### 에러 케이스
| 상황 | 에러 식별자 | 결과 |
|---|---|---|
| `month` 형식이 틀림(`2026-1`, `2026-13`, `0000-01`, 빈 문자열, 비ASCII 숫자) | `INVALID_PARAMETER` | 400 |
| 토큰 없음·무효·만료, 없는 유저 | `AUTH_INVALID_TOKEN` | 401 |
| DB 연결 실패·타임아웃 | `unknown_error` | 500 |

- 새 `ErrorEnum`은 없다. 쿼리 검증 에러는 필드별 표(`VALIDATION_FIELD_ERRORS`, 본문 필드만)에 걸리지 않아 `INVALID_PARAMETER`가 된다. 응답·로그에 입력값을 싣지 않는 규칙은 기존 핸들러가 지킨다.
- 404는 없다. 남의 사용량을 고르는 입력이 없다.
- 검사 순서: 현재 유저(401) → `month` 형식(400). FastAPI는 의존성(`CurrentUser`)을 쿼리 검증보다 먼저 풀어, 토큰 없이 틀린 `month`를 보내면 401이다(router 테스트로 확인한다).

### 동시성
| 상황 | 결과 |
|---|---|
| 집계와 조회가 겹침 | 조회는 SELECT 하나라 집계 트랜잭션의 커밋 전이나 후 중 한 시점을 본다. 섞인 값은 없다 |
| 같은 조회의 반복 | 읽기만 하므로 멱등. 잠정 값은 그 사이 집계로 바뀔 수 있다 |

### 의존 리소스
- PostgreSQL `daily_usage`(읽기만). 앱 엔진(`app.state.engine`)을 쓴다. 쓰기 권한이나 새 테이블·인덱스는 필요 없다.
- `CurrentUser`, `Clock`.
- 쿠버네티스는 쓰지 않는다.

## 테스트 범위
| 확인할 것 | 어디서 |
|---|---|
| 합계 계산: 일별 0 채우기(28·29·30·31일 달), 여러 workspace 합, 같은 이름·다른 uid가 따로 나옴과 첫·마지막 날짜, `workspaces` 순서, 정수 합 뒤 한 번만 반올림(일별 합·workspace별 합이 월 합계와 다른 예), `ROUND_HALF_UP` 경계(`x.xx5`), 행 없음 | 단위(순수 함수) |
| `month` 기본값이 `Clock`의 UTC 달(UTC 달 마지막 날 23:59와 다음 날 00:00), 첫날·마지막 날 계산(`9999-12` 포함) | 단위(서비스, 가짜 저장소·고정 `Clock`) |
| 200 응답 형태와 `amount` 문자열, `month` 형식 400, 401(토큰 없이 틀린 `month`도 401), 반복 쿼리는 마지막 값, OpenAPI에 200·400·401·500만 있고 응답 example이 schema로 검증됨 | 단위(`TestClient`) |
| 저장소 조회: 다른 유저 행이 섞이지 않음, 달 경계(전달 마지막 날·다음 달 첫날 제외) | 통합(PostgreSQL) |
| 집계 결과를 그대로 조회: 구간을 넣고 집계를 돌린 뒤 API 값이 맞음 | 통합(PostgreSQL, 앱) |

## 다른 기능에 넘기는 규칙
| 기능 | 지켜야 할 것 |
|---|---|
| `ui-usage` | `amount`는 문자열이다. 표시만 하고, 차트 높이처럼 숫자가 필요하면 `usage_ms`나 `Number(amount)`를 표시용으로만 쓴다(합계를 다시 계산하지 않는다. 일별·workspace별 금액을 더하면 `total.amount`와 1원 미만으로 다를 수 있다). `days`는 그 달 모든 날짜라 그대로 축으로 쓴다. 이번 달 남은 날짜도 0으로 온다. 최근 값은 잠정이라 몇 분 늦을 수 있다고 안내한다. 같은 이름의 workspace는 `first_date`~`last_date`로 구분해 보여 준다 |

## 확인 필요
- 없음
