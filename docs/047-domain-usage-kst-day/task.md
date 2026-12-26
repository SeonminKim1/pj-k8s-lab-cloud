# TASK: domain-usage-kst-day

## 실행 흐름
1. (순차) T1
2. (순차) T2 → 독립 리뷰
3. (순차) T3
4. (순차) T4

## 작업
- [x] T1 [domain-usage-kst-day] 한국 날짜 자르기: `USAGE_TIME_ZONE`·`USAGE_ZONE`, `split_by_day`·`span_dates`·`recompute_range`·`day_start`, 저장소 범위 조회의 한국 자정, `DailyUsageBatch.rebuilt` + 단위 테스트, 기존 통합 테스트의 자정 단언 고치기 — 선행: 없음
- [x] T2 [domain-usage-kst-day] 다시 집계: 마이그레이션 `0004`(`daily_usage_basis`), `db_tables`, 저장소의 기준 확인·지우기·표시 해제·기준 기록, 통합 테스트 fixture의 기준 행 + 통합 테스트 — 선행: T1
- [x] T3 [domain-usage-kst-day] 조회와 로그: `UsageService`의 기본 달(한국), API 설명의 UTC 문구, OpenAPI 스냅샷, `billing_handlers`의 다시 집계 로그 + 테스트 — 선행: T1
- [x] T4 [domain-usage-kst-day] 문서와 로컬 확인: `docs/deploy.md`(다시 집계·되돌리기), `docs/getting-started.md`(API 표·환경 변수 설명의 UTC), `backend/CLAUDE.md` 고유 모듈, 017·018 spec 머리 한 줄, `docs/overview.md`·README의 "UTC 일 단위", 로컬 k3d에서 다시 집계 확인 — 선행: T2, T3

- T2는 돈·데이터를 바꾸는 작업이라 끝나면 독립 리뷰를 받는다.
- T2 리뷰에서 T4로 넘긴 것: deploy.md에 "다시 집계가 문장 시간 제한(`DATABASE_STATEMENT_TIMEOUT_MS`)에 걸려 되풀이되면 값을 올린다"와 "마이그레이션(API) 전에 새 operator가 뜨면 기준 테이블이 없어 집계가 에러로 끝나다가 마이그레이션 뒤 회복한다"를 적는다.
- design-notes와 로드맵은 같은 PR의 `ui-kst-display`를 마친 뒤 함께 쓴다.
