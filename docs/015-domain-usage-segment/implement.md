# IMPLEMENT: domain-usage-segment

## 진행 기록
- ▶ 1단계 T1 시작 — 사용 구간 모델, 끝 사유, 크기별 단가 상수.
- ✔ T1 완료 — `models/usage_segment_models.py`(`UsageEndReason`, `UNIT_PRICES`, `UsageSegment`), `tests/test_usage_segment_models.py`(7개). 단위 824개 통과. 시각의 UTC 변환은 행을 만드는 저장소가 맡는다(SPEC "시각").
- ▶ 2단계 T2 시작 — 테이블 정의, 마이그레이션 `0002`, 정의·제약 테스트.
- ✔ T2 완료 — `db_tables.py`(`usage_segments`), `migrations/versions/0002_create_usage_segments.py`, 통합 `conftest.py`(TRUNCATE), `test_migrations.py`(제약·인덱스 정의 문자열, CHECK 값 = enum), `test_usage_segment_constraints.py`. 통합 27개, 단위 824개 통과, 개발 DB `0002` 적용. 정의 테스트가 찾은 버그 둘을 고쳤다: 마이그레이션 CHECK 이름에 접두사가 두 번 붙음(`op.f()`로 해결), 열린 구간 둘이 부분 유니크보다 배타 제약에 먼저 걸림(배타 제약을 부분 유니크 인덱스 뒤에 SQL로 만듦. `op.create_exclude_constraint`는 식을 받지 못함).

## spec과 달라진 점
- 없음.

## plan과 달라진 점
- 배타 제약은 마이그레이션에서 테이블과 함께가 아니라 부분 유니크 인덱스 뒤에 SQL(`ALTER TABLE ... ADD CONSTRAINT`)로 만든다. PostgreSQL이 인덱스를 만든 순서대로 검사해, 그래야 열린 구간 둘이 "이미 열림"(`uq_usage_segments_open`)으로 구분된다.

## 완료 체크리스트
- [ ] `uv run ruff check .`, `uv run ruff format .` 통과
- [ ] 레이어 규칙·파일 이름 준수
- [ ] `uv run pytest`, `uv run pytest -m integration` 통과
- [ ] 마이그레이션 `alembic upgrade head`가 개발 DB에서 동작
- [ ] `backend/CLAUDE.md`, `docs/overview.md`, `docs/design-notes.md`, `docs/roadmap.md` 갱신
- [ ] task.md 체크리스트 모두 완료

## 메모
