# IMPLEMENT: component-billing-daily

## 진행 기록
- ▶ 1단계 (병렬) T1, T2 시작 — 데이터 구조(마이그레이션 `0003`)와 날짜 자르기 순수 함수. 서로의 코드를 쓰지 않아 병렬 묶음이고, 진행은 T1부터 하나씩 한다.
- ✔ T1 완료 — `db_tables.py`(`daily_usage`, `aggregated_at`·CHECK·부분 인덱스, `ix_usage_segments_closed_at` 삭제), 마이그레이션 `0003`, `test_migrations.py`(기존 기대값 수정, `daily_usage` 기대값 테스트 둘), 통합 `TRUNCATE`, 낡은 주석. 단위 884·통합 52 통과. downgrade 대칭은 기존 `test_downgrade_and_upgrade`(base까지 내렸다 올린 뒤 정의 문자열 비교)가 0003을 지나며 확인한다.

## spec과 달라진 점
- 없음

## 완료 체크리스트
- [ ] `uv run ruff check .`, `uv run ruff format .` 통과
- [ ] 레이어 규칙 준수(`models/` 순수 함수 예외는 `backend/CLAUDE.md`에 기록)
- [ ] operator를 띄워 `daily_usage`에 행이 생기는지 직접 확인
- [ ] `uv run pytest`, `uv run pytest -m integration` 통과, 기존 `tests/k8s/test_workspace_metering.py` 통과
- [ ] README 환경 변수 표, `backend/CLAUDE.md`, `docs/design-notes.md`, `docs/roadmap.md` 갱신
- [ ] task.md 체크리스트 모두 완료

## 메모
