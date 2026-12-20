# IMPLEMENT: component-billing-daily

## 진행 기록
- ▶ 1단계 (병렬) T1, T2 시작 — 데이터 구조(마이그레이션 `0003`)와 날짜 자르기 순수 함수. 서로의 코드를 쓰지 않아 병렬 묶음이고, 진행은 T1부터 하나씩 한다.
- ✔ T1 완료 — `db_tables.py`(`daily_usage`, `aggregated_at`·CHECK·부분 인덱스, `ix_usage_segments_closed_at` 삭제), 마이그레이션 `0003`, `test_migrations.py`(기존 기대값 수정, `daily_usage` 기대값 테스트 둘), 통합 `TRUNCATE`, 낡은 주석. 단위 884·통합 52 통과. downgrade 대칭은 기존 `test_downgrade_and_upgrade`(base까지 내렸다 올린 뒤 정의 문자열 비교)가 0003을 지나며 확인한다.
- ✔ T2 완료 — `models/daily_usage_models.py`(`UsageSpan`·`DailyUsage`·`DailyUsageBatch`, `span_dates`·`split_by_utc_day`·`recompute_range`·`sum_days`), `tests/test_daily_usage_models.py` 22개. 단위 906 통과. plan에 없던 공개 함수 `span_dates`(구간이 걸친 첫·마지막 날짜)를 더했다. `recompute_range`와 테스트가 함께 쓴다.
- ■ 1단계 완료 — 다음: 2단계 T3 (집계 저장소 `aggregate_batch`와 통합 테스트)
- ▶ 2단계 (순차) T3 시작 — 배치 하나를 트랜잭션 하나로 처리하는 집계 저장소.
- ✔ T3 완료 — `repository/daily_usage_repository.py`(`aggregate_batch`: 정수 두 개 try-lock, 닫힌 구간 `id` 순서 배치, 열린 구간은 마지막 배치에서만, workspace별 범위 다시 계산 → upsert·삭제 → 반영 표시), 통합 테스트 도구 `daily_usage_support.py`(구간 직접 넣기, 처음부터 다시 만들기), `test_daily_usage_repository.py` 11개. 단위 906·통합 63 통과.
- T3 리뷰가 길이 0 닫기 반례를 재현해 `recompute_range`를 고쳤다(아래 "spec과 달라진 점").
- ■ 2단계 완료 — 다음: 3단계 T4 (회귀 시나리오 통합 테스트), T5 (서비스와 조립)

## spec과 달라진 점
- **길이 0 구간도 날짜 범위의 시작에 넣는다**(T3 리뷰에서 찾음): 처음 SPEC은 "날짜를 만들지 않는 구간은 범위에 넣지 않는다"였다. 그러면 잠정으로 들어갔던 열린 구간이 길이 0으로 닫힐 때 잠정 행이 남는다. 시작에는 넣고 끝에는 넣지 않도록 `recompute_range`와 SPEC "날짜 범위"를 고쳤다. 단위·통합 테스트를 더했다.
- SPEC "동시성" 표에 "닫힌 구간 조회와 열린 구간 조회 사이의 닫기" 행을 더했다(동작 변경 없음).

## 완료 체크리스트
- [ ] `uv run ruff check .`, `uv run ruff format .` 통과
- [ ] 레이어 규칙 준수(`models/` 순수 함수 예외는 `backend/CLAUDE.md`에 기록)
- [ ] operator를 띄워 `daily_usage`에 행이 생기는지 직접 확인
- [ ] `uv run pytest`, `uv run pytest -m integration` 통과, 기존 `tests/k8s/test_workspace_metering.py` 통과
- [ ] README 환경 변수 표, `backend/CLAUDE.md`, `docs/design-notes.md`, `docs/roadmap.md` 갱신
- [ ] task.md 체크리스트 모두 완료

## 메모
