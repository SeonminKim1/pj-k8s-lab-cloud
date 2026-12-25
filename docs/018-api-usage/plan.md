# PLAN: api-usage

## 변경 파일

### `src/schemas/`
| 파일 | 변경 |
|---|---|
| `usage_request.py` (새) | 쿼리 타입 `UsageMonthQuery`(`str \| None`, `Query(pattern=...)`, `openapi_examples`)와 형식 설명 |
| `usage_response.py` (새) | `UsageTotal`·`UsageDay`·`UsageWorkspace`·`UsageResponse`, 응답 example 상수 |

- `month` 정규식: `^(000[1-9]|00[1-9][0-9]|0[1-9][0-9]{2}|[1-9][0-9]{3})-(0[1-9]|1[0-2])$`. `0000`을 빼려고 연도를 나눠 쓴다(Pydantic 기본 엔진인 Rust `regex`는 lookahead가 없다). `\d`는 유니코드 숫자(예: 데바나가리)도 받아 `[0-9]`만 쓴다(리뷰에서 실측).
- `amount`는 `Decimal` 필드다. JSON은 `"250.00"` 문자열, OpenAPI 응답 schema는 `string`이다(리뷰에서 실측). router 테스트로 고정한다.

### `src/repository/`
| 파일 | 변경 |
|---|---|
| `daily_usage_repository.py` | 읽기 메서드 `list_for_owner(owner_id, first_day, last_day) -> list[DailyUsage]` 추가. `BETWEEN`, 트랜잭션 없이 연결 하나에 SELECT 하나 |

- 새 저장소 파일을 만들지 않는다. `daily_usage` 접근은 한 저장소에 둔다(테이블당 저장소 하나).

### `src/services/`
| 파일 | 변경 |
|---|---|
| `usage_summary.py` (새, 순수 함수) | `month_bounds(year, month) -> (첫날, 마지막 날)`, `to_amount(price_ms) -> Decimal`, `summarize_month(rows, *, month, first_day, last_day) -> UsageResponse`(SPEC 4·5단계) |
| `usage_service.py` (새) | `UsageService(repository, clock)`. `get_month(user, month)`: 달 결정 → 경계 → 조회 → `summarize_month` |

- 합산·순서·반올림을 순수 함수로 떼어 DB 없이 테스트한다. DB 의존이 없어 클래스·주입 없이 import한다(스택 "의존성 주입" 예외).
- 서비스는 완성된 응답 객체를 돌려준다(워크스페이스 서비스와 같다).
- 집계 쪽 `models/daily_usage_models.py`에 두지 않는다. 그곳은 집계 저장소가 불러야 해서 `models/`에 둔 예외이고, 조회 합계는 저장소가 부르지 않는다.

### `src/routers/`
| 파일 | 변경 |
|---|---|
| `usage_router.py` (새) | `APIRouter(prefix="/usage", tags=["usage"], responses={401, 500})`, `GET ""`에 400과 200 example. 설명에 잠정 규칙과 에러 문서 경로 |

### `src/core/`, `src/main.py`
| 파일 | 변경 |
|---|---|
| `core/dependencies.py` | `get_daily_usage_repository`(앱 엔진), `get_usage_service`(`SystemClock`) |
| `main.py` | `usage_router` 등록 |

### 테스트
| 파일 | 내용 |
|---|---|
| `tests/test_usage_summary.py` (새) | SPEC 테스트 범위의 순수 함수 행 |
| `tests/test_usage_service.py` (새) | 기본 달(`Clock`), 경계, 저장소에 넘기는 인자. 가짜 저장소 |
| `tests/test_usage_router.py` (새) | 응답 형태, 400·401, 반복 쿼리, OpenAPI. `get_usage_service`를 가짜로 덮는다 |
| `tests/integration/test_daily_usage_repository.py` | `list_for_owner`: 다른 유저 제외, 달 경계 |
| `tests/integration/test_usage_api.py` (새) | 구간 → 집계(`daily_usage_support.aggregate_all`) → API 값 |

### 문서
- `README.md` API 표에 한 줄.
- `backend/CLAUDE.md` 고유 모듈: `usage_summary.py`·`usage_service.py`, `daily_usage_repository.py` 항목에 읽기 메서드.
- `docs/roadmap.md`(`api-usage` 체크, 현재 상태), `docs/overview.md` 6단계 행 확인.
- `docs/design-notes.md`와 "한눈에 보기"(설계 고민: 금액 문자열과 한 번만 반올림, uid를 숨긴 채 같은 이름 구분).

## 데이터 변경
- 없음. 기존 `daily_usage`와 인덱스 `ix_daily_usage_owner_id_usage_date`를 읽기만 한다. 마이그레이션 없음.

## 외부 의존성
- 없음. 새 패키지 없음, 쿠버네티스 호출 없음.

## 리스크 / 확인할 것
- **Decimal의 OpenAPI 표현**: 출력 schema가 `string`인 것은 FastAPI가 입력·출력 schema를 나누는 기본값에 기댄다. 확인됨(리뷰 실측), 테스트로 고정한다.
- **검사 순서**: 토큰 없이 틀린 `month`는 401이다. 확인됨(리뷰 실측, `HTTPBearer(auto_error=False)`라 검증 에러가 쌓이지 않고 의존성이 먼저 풀린다), 테스트로 고정한다.

## 변경: 2026-12-20 `summarize_month` 인자 (T3)
- `summarize_month(rows, *, month, first_day, last_day)` 대신 `summarize_month(rows, *, year, month)`로 두고, 경계는 안에서 `month_bounds`로 구한다. 달과 경계가 어긋난 값으로 들어올 여지가 없다(T3 리뷰).
