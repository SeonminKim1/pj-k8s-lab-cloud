# IMPLEMENT: domain-usage-segment

## 진행 기록
- ▶ 1단계 T1 시작 — 사용 구간 모델, 끝 사유, 크기별 단가 상수.
- ✔ T1 완료 — `models/usage_segment_models.py`(`UsageEndReason`, `UNIT_PRICES`, `UsageSegment`), `tests/test_usage_segment_models.py`(7개). 단위 824개 통과. 시각의 UTC 변환은 행을 만드는 저장소가 맡는다(SPEC "시각").
- ▶ 2단계 T2 시작 — 테이블 정의, 마이그레이션 `0002`, 정의·제약 테스트.
- ✔ T2 완료 — `db_tables.py`(`usage_segments`), `migrations/versions/0002_create_usage_segments.py`, 통합 `conftest.py`(TRUNCATE), `test_migrations.py`(제약·인덱스 정의 문자열, CHECK 값 = enum), `test_usage_segment_constraints.py`. 통합 27개, 단위 824개 통과, 개발 DB `0002` 적용. 정의 테스트가 찾은 버그 둘을 고쳤다: 마이그레이션 CHECK 이름에 접두사가 두 번 붙음(`op.f()`로 해결), 열린 구간 둘이 부분 유니크보다 배타 제약에 먼저 걸림(배타 제약을 부분 유니크 인덱스 뒤에 SQL로 만듦. `op.create_exclude_constraint`는 식을 받지 못함).
- ▶ 3단계 T3 시작 — 저장소와 순차 동작 통합 테스트.
- ✔ T3 완료 — `repository/usage_segment_repository.py`(`open`·`touch`·`close`·`get_open`·`list_open`), `integration/test_usage_segment_repository.py`(16개). 통합 43개, 단위 824개 통과. 변이 확인: 닫기 끝 시각을 `COALESCE(GREATEST(:ended, started_at), last_seen_at)`로 바꾸면 `test_close_unknown_end_uses_last_seen`이 실패한다.

- ▶ 4단계 T4 시작 — 동시성 테스트, 잠금 제거 변이 확인, 문서 갱신.
- ✔ T4 완료 — `integration/test_usage_segment_concurrency.py`(동시 열기 5개, 닫기 중 온 열기, 잠금을 기다린 닫기의 `closed_at`). 테스트 연결이 잠금을 먼저 쥐고 `pg_locks` 대기를 확인한 뒤 푼다(5번 반복 같은 결과). 행 잠금 대기(`transactionid`)는 `pg_locks.database`가 NULL이라 `pg_stat_activity`의 DB로 거른다. 잠금 제거 변이: 닫기 중 온 열기가 닫히는 구간을 돌려받아 결과 확인에서 실패, 동시 열기는 대기 시간 초과로 실패. 통합 46개, 단위 824개 통과. 리뷰 반영: `closed_at` 테스트 추가(`now()`로 바꾸면 실패. 행 잠금 대기로는 확인할 수 없어 advisory lock 대기로 봄), 동시 열기는 advisory lock 대기만 셈, 대기 상한 3초(statement_timeout 5초보다 짧게). 문서: `backend/CLAUDE.md`, `docs/overview.md`, `docs/design-notes.md` 16장과 "한눈에 보기", `docs/roadmap.md`.
- ■ 완료 체크 중 통합 테스트가 25번 중 1번 실패 — `test_close_with_end`가 DB 시각인 `closed_at`을 호스트 시계(`datetime.now`)와 비교했다. 호스트가 잠든 동안 Docker VM 시계가 멈춰 DB 시계가 약 16분 뒤처졌다. DB의 `clock_timestamp()`와 비교하게 고친 뒤 15번 반복 모두 통과.
## spec과 달라진 점
- 에러 케이스에 "시간대 없는 시각은 `ValueError`"를 더했다(T3 리뷰. 구현에서 정한 규칙을 SPEC에 올림).

## plan과 달라진 점
- 배타 제약은 마이그레이션에서 테이블과 함께가 아니라 부분 유니크 인덱스 뒤에 SQL(`ALTER TABLE ... ADD CONSTRAINT`)로 만든다. PostgreSQL이 인덱스를 만든 순서대로 검사해, 그래야 열린 구간 둘이 "이미 열림"(`uq_usage_segments_open`)으로 구분된다.
- 닫기의 끝 시각은 SQL `CASE` 대신 Python에서 두 식 중 하나를 고른다(`ended_at`이 None이면 `last_seen_at` 열, 아니면 `GREATEST(CAST(:ended), started_at)`). 결과는 같고, NULL 바인드가 아예 생기지 않는다.
- 동시성 테스트는 순차 테스트와 나눠 `integration/test_usage_segment_concurrency.py`(T4)에 둔다.

## 완료 체크리스트
- [x] `uv run ruff check .`, `uv run ruff format .` 통과
- [x] 레이어 규칙·파일 이름 준수(`*_models.py`, `*_repository.py`, `db_tables.py`)
- [x] `uv run pytest`(824개), `uv run pytest -m integration`(46개, 15번 반복) 통과
- [x] 마이그레이션 `alembic upgrade head`가 개발 DB에서 동작(`0002 (head)`)
- [x] `backend/CLAUDE.md`, `docs/overview.md`, `docs/design-notes.md`(16장, "한눈에 보기"), `docs/roadmap.md` 갱신
- [x] task.md 체크리스트 모두 완료
- README: API·실행 방법이 바뀌지 않아 고칠 것 없음

## 메모
