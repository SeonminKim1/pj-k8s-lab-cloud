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
- ▶ 3단계 (병렬) T4, T5 시작 — 회귀 시나리오 테스트, 이어서 서비스와 조립.
- ✔ T4 완료 — `test_daily_usage_scenarios.py` 6개(며칠째 열린 구간, 배치 경계 반례, 고정 시드 임의 시나리오 4개). 기대값은 구간 전체를 순수 함수로 합친 값과 `rebuild` 두 가지로 비교한다. 코드를 일부러 틀리게 바꾼 다섯 변형(열린 구간을 모든 배치에서 읽기, 길이 0 구간을 범위에서 빼기, 끝에서 기존 최대 날짜 빼기, 열린 구간 시작을 하루 뒤로, 범위 안 구간을 미반영만 읽기)이 모두 실패함을 확인했다. 통합 70 통과.
- ✔ T5 완료 — `services/daily_usage_service.py`(배치 반복, 끝 조건, 첫·중간 배치 잠금 실패, 실패 전파, 배치 크기 1 이상), `operator_settings.py`(`OPERATOR_BILLING_INTERVAL_S`, 기본 300, 유한한 양수), `dependencies.py`(`build_daily_usage_service`), `k8s/conftest.py` 환경 변수 목록. 단위 919·통합 70 통과.
- ■ 3단계 완료 — 다음: 4단계 T6 (operator 진입점)
- ▶ 4단계 T6 시작 — operator 진입점.
- ✔ T6 완료 — `operators/billing_handlers.py`(`run_daily_usage_aggregation`), `main.py`(백그라운드 태스크 목록 `MEMO_BACKGROUND_TASKS`, cleanup이 모두 취소·대기 후 엔진 닫기). 단위 922 통과, 클러스터 `test_workspace_metering.py` 5 통과. 직접 확인: operator 재시작 뒤 테스트 DB의 닫힌 구간 7개 중 6개가 반영되고 `daily_usage` 합이 구간 길이와 밀리초까지 같다(1개는 마지막 시작 뒤 닫혀 다음 주기 몫).
- ■ 4단계 완료 — 다음: 5단계 T7 (문서)
- ▶ 5단계 T7 시작 — 문서.
- ✔ T7 완료 — `backend/CLAUDE.md`(새 모듈 셋, `models/` 순수 함수 예외, operator·설정·`db_tables`·구간 저장소 줄), README 환경 변수, `docs/design-notes.md` 18절과 "한눈에 보기", `docs/roadmap.md`. 컬럼은 SPEC 그대로라 `docs/overview.md`는 고치지 않았다. task의 "새 모듈 넷" 중 `billing_handlers.py`는 별도 항목이 아니라 기존 operator 줄에 합쳤다.
- ■ 5단계 완료 — 모든 작업 완료
- ▶ T8 시작 — 코드 리뷰: 집계와 metering 닫기·열기의 경합.
- ✔ T8 완료 — 집계가 대상 workspace 잠금(`lock_workspace`)을 uid 순서로 건 뒤 대상 구간을 다시 읽는다. 결정적 경합 테스트와 같은 workspace 밀린 구간 테스트 추가, 밀린 구간 테스트는 여러 workspace로 바꿈(같은 workspace는 한 배치에 모두 반영). 변형 둘(잠금 빼기, 잠금 뒤 다시 읽기 빼기)이 실패함을 확인. 단위 922·통합 72·클러스터 metering 5 통과.

## spec과 달라진 점
- **길이 0 구간도 날짜 범위의 시작에 넣는다**(T3 리뷰에서 찾음): 처음 SPEC은 "날짜를 만들지 않는 구간은 범위에 넣지 않는다"였다. 그러면 잠정으로 들어갔던 열린 구간이 길이 0으로 닫힐 때 잠정 행이 남는다. 시작에는 넣고 끝에는 넣지 않도록 `recompute_range`와 SPEC "날짜 범위"를 고쳤다. 단위·통합 테스트를 더했다.
- SPEC "동시성" 표에 "닫힌 구간 조회와 열린 구간 조회 사이의 닫기" 행을 더했다(동작 변경 없음).
- 코드 리뷰(T8): 집계가 대상 workspace 잠금을 건 뒤 다시 읽는다(SPEC "집계 한 번" 3·4단계, 동시성 표). 같은 workspace의 밀린 닫힌 구간은 배치 크기를 넘어도 한 배치에 반영한다.

## 완료 체크리스트
- [x] `uv run ruff check .`, `uv run ruff format .` 통과
- [x] 레이어 규칙 준수(`models/` 순수 함수 예외는 `backend/CLAUDE.md`에 기록)
- [x] operator를 띄워 `daily_usage`에 행이 생기는지 직접 확인
- [x] `uv run pytest`, `uv run pytest -m integration` 통과, 기존 `tests/k8s/test_workspace_metering.py` 통과
- [x] README 환경 변수 표, `backend/CLAUDE.md`, `docs/design-notes.md`, `docs/roadmap.md` 갱신
- [x] task.md 체크리스트 모두 완료

## 메모
- 통합 테스트는 테스트 DB 하나를 함께 쓴다. 두 pytest를 동시에 돌리면(예: 독립 리뷰어와 작성자가 함께) 스키마 준비가 서로를 지워 `relation does not exist`·유니크 위반으로 엉뚱하게 실패한다. T4에서 한 번 겪었고, 단독으로는 10회 연속 통과했다. 리뷰가 도는 동안에는 통합 테스트를 돌리지 않는다.
