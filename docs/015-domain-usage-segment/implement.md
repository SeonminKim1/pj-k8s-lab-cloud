# IMPLEMENT: domain-usage-segment

## 진행 기록
- ▶ 1단계 T1 시작 — 사용 구간 모델, 끝 사유, 크기별 단가 상수.
- ✔ T1 완료 — `models/usage_segment_models.py`(`UsageEndReason`, `UNIT_PRICES`, `UsageSegment`), `tests/test_usage_segment_models.py`(7개). 단위 824개 통과. 시각의 UTC 변환은 행을 만드는 저장소가 맡는다(SPEC "시각").

## spec과 달라진 점
- 없음.

## 완료 체크리스트
- [ ] `uv run ruff check .`, `uv run ruff format .` 통과
- [ ] 레이어 규칙·파일 이름 준수
- [ ] `uv run pytest`, `uv run pytest -m integration` 통과
- [ ] 마이그레이션 `alembic upgrade head`가 개발 DB에서 동작
- [ ] `backend/CLAUDE.md`, `docs/overview.md`, `docs/design-notes.md`, `docs/roadmap.md` 갱신
- [ ] task.md 체크리스트 모두 완료

## 메모
