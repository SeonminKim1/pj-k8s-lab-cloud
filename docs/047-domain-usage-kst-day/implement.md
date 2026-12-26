# IMPLEMENT: domain-usage-kst-day

## 진행 기록
- ✔ T1 완료: 시간대 상수 `USAGE_TIME_ZONE`, 한국 날짜로 자르기(`local_date`·`day_start`·`split_by_day`), 저장소 범위 조회의 한국 자정, `DailyUsageBatch.rebuilt`. 테스트 입력은 코드 상수가 아니라 `Asia/Seoul`을 직접 적는다(상수를 쓰면 상수를 UTC로 바꿔도 통과했다).
- ✔ T2 완료: 마이그레이션 `0004`(`daily_usage_basis`), `_ensure_basis`(지우기·표시 해제·기준 기록을 한 트랜잭션에서), 통합 테스트 fixture의 기준 행. 독립 리뷰가 "지우기를 빼도 통과한다"는 테스트 구멍을 찾아, 다시 계산 범위 밖의 UTC 행을 넣어 고쳤다. 변이: 다시 집계 호출 빼기 4개, 지우기 빼기 3개, 표시 해제 빼기 2개 실패.
- ✔ T3 완료: 사용량 API의 기본 달(한국), API 설명, OpenAPI 스냅샷, 다시 집계 INFO 로그(반영한 구간이 없어도).
- ✔ T4 완료: `docs/deploy.md`(다시 집계·되돌리기), getting-started·overview·README의 UTC, `backend/CLAUDE.md`, 017·018 spec 머리 한 줄, 로컬 k3d 확인.

## 직접 확인 (로컬 k3d `k8s-lab-app`, UTC 집계가 쌓인 DB에 새 이미지)
| 확인 | 결과 |
|---|---|
| 마이그레이션 | `alembic_version` `0004` |
| operator 로그 | "일 집계를 Asia/Seoul 날짜로 다시 만들었다: 구간 42개 반영, workspace 37개, 행 37개 씀" 한 번 |
| workspace별 합계 | 37개 모두 `usage_ms`·`price_ms` 합이 배포 전과 같다 |
| 날짜 | UTC 12/24 15시 이후에 쓴 workspace 10개의 날짜가 12/24에서 12/25(한국)로 옮겨 갔다 |
| operator 재시작 | 다시 집계하지 않음(로그 없음, 기준 `updated_at` 그대로) |
| 사용량 API | 기본 달 `2026-12`, 날짜 한국 기준 |

## spec과 달라진 점
- 없음.

## 완료 체크리스트
- [x] `uv run ruff check .`, `uv run ruff format .` 통과
- [x] `uv run pytest` 1283개, `-m integration` 83개, 콘솔 `npm test` 통과
- [x] 레이어 규칙(판단은 `models/`의 순수 함수, 다시 집계는 저장소의 트랜잭션 안)
- [x] `/docs`·스냅샷에서 사용량 API 설명이 한국 날짜
- [x] 틀려진 문서를 고침: `CLAUDE.md`(SPEC 커밋), `docs/deploy.md`, `docs/getting-started.md`, `docs/overview.md`, `README.md`, `backend/CLAUDE.md`, 017·018 spec
- [x] task.md 체크리스트 모두 완료

## 메모
- design-notes(47)와 로드맵은 같은 PR의 `ui-kst-display` T3에서 함께 썼다.
