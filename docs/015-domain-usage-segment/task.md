# TASK: domain-usage-segment

## 실행 흐름
1. (순차) T1
2. (순차) T2
3. (순차) T3
4. (순차) T4

- 새 `ErrorEnum`과 진입점(라우터·handler)이 없어 스택 기본 순서의 에러·진입점 작업은 없다.
- 각 작업은 앞 작업의 코드에 직접 의존해 병렬 묶음이 없다.

## 작업
- [x] T1 [domain-usage-segment] models: `usage_segment_models.py`(`UsageEndReason`, `UNIT_PRICES`, `UsageSegment`) + `test_usage_segment_models.py`(모든 크기에 단가, 값 목록, 모델) — 선행: 없음
- [x] T2 [domain-usage-segment] 테이블·마이그레이션: `db_tables.py`의 `usage_segments`(컬럼, CHECK 6, 부분 유니크, 배타 제약, 인덱스 2), `0002_create_usage_segments.py`(`btree_gist`), 통합 `conftest.py` TRUNCATE. `test_migrations.py`에 스키마 비교(`ExcludeConstraint`를 차이로 잘못 보고하면 이 제약만 `include_object`로 빼기), CHECK 값 = enum, 배타 제약·부분 유니크 정의 문자열, 내렸다 올리기. 제약 위반 행을 직접 넣어 거절되는 테스트는 새 파일 `integration/test_usage_segment_constraints.py` — 선행: T1
- [x] T3 [domain-usage-segment] repository: `usage_segment_repository.py`(`open`·`touch`·`close`·`get_open`·`list_open`, workspace 잠금) + `integration/test_usage_segment_repository.py`의 순차 동작(열기 새로·이미 열림, 당겨 올리기, 마지막 확인 보정, `touch`가 뒤로 가지 않음, 닫기 값 지정·`None`(`last_seen_at > started_at` 데이터)·보정·반복, 조회, UTC·밀리초) — 선행: T2
- [x] T4 [domain-usage-segment] 동시성과 문서: 순서를 강제한 동시 열기·닫기-열기 경합 테스트(`pg_locks` 대기), 저장소 잠금 제거 변이 확인. 문서 갱신(`backend/CLAUDE.md` 고유 모듈, `docs/overview.md` 데이터 모델, `docs/design-notes.md`와 "한눈에 보기", `docs/roadmap.md`) — 선행: T3
