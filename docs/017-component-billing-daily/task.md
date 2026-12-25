# TASK: component-billing-daily

## 실행 흐름
1. (병렬) T1, T2
2. (순차) T3
3. (병렬) T4, T5
4. (순차) T6
5. (순차) T7

- 새 `ErrorEnum`과 라우터가 없어 스택 기본 순서의 에러·라우터 작업은 없다. 진입점은 operator(T6)다.
- 병렬 묶음은 서로의 코드를 쓰지 않는다는 뜻이다. 진행은 하나씩 한다(작업 확인).
- 작업마다 끝나면 `uv run pytest`와 `uv run pytest -m integration`이 통과해야 한다.
- 이슈 트래커가 설정돼 있지 않아 이슈는 만들지 않는다.

## 작업
- [x] T1 [component-billing-daily] 데이터 구조: `db_tables.py`(`daily_usage` 테이블, `usage_segments`의 `aggregated_at`·CHECK·부분 인덱스 추가와 `ix_usage_segments_closed_at` 삭제, 낡은 주석 정리), 마이그레이션 `0003`(upgrade·downgrade), `usage_segment_repository.py` 모듈 설명. 테스트: `integration/test_migrations.py`(기존 기대값 수정, `daily_usage` 기대값 테스트 둘 추가), `integration/conftest.py`의 `TRUNCATE`에 `daily_usage`, `integration/test_usage_segment_concurrency.py` 근거 주석 — 선행: 없음
- [x] T2 [component-billing-daily] 모델과 순수 함수: `models/daily_usage_models.py`(`UsageSpan`, `DailyUsage`, `DailyUsageBatch`, `split_by_utc_day`, `recompute_range`, `sum_days`). 단위 테스트 `test_daily_usage_models.py`: 자르기(하루 안, 자정 걸침, 여러 날, 자정에 끝남, 길이 0, 단가 섞임, 시간대 없음), 날짜 범위(닫힌 구간, 열린 구간의 기존 행 있음·없음, 기존 행이 끝보다 늦음, 거꾸로 된 범위) — 선행: 없음
- [x] T3 [component-billing-daily] repository: `repository/daily_usage_repository.py`의 `aggregate_batch`(SPEC "집계 한 번" 1~7단계, 정수 두 개 try-lock, 열린 구간은 마지막 배치에서만). 통합 테스트 `integration/test_daily_usage_repository.py`: PRD 완료 기준(자정 걸침, 두 번 돌려도 같음, 열린 구간 잠정 → 닫힌 뒤 바뀜, 단가 섞임, 읽은 뒤 커밋된 닫기, 잠정 뒤 날짜 행 지움, 밀린 구간을 작은 배치로 반영), try-lock 건너뜀, 읽은 시각이 UTC. 테스트 헬퍼 "처음부터 다시 만든 결과"(한 트랜잭션에서 비우고 표시를 지운 뒤 다시 돌림)도 여기서 만든다 — 선행: T1, T2
- [x] T4 [component-billing-daily] 회귀 시나리오 통합 테스트 `integration/test_daily_usage_scenarios.py`: 며칠째 열린 구간이 여러 번의 집계에 걸쳐 앞 날짜 행이 처음부터 다시 만든 결과와 같음, 배치 경계 반례(닫힌 구간이 뒤 배치로 밀림), 고정 시드 임의 시나리오를 여러 회차·작은 배치로 집계한 결과가 처음부터 다시 만든 결과와 같음 — 선행: T3
- [x] T5 [component-billing-daily] service와 조립: `services/daily_usage_service.py`(배치 반복, 끝 조건, 잠금 실패 처리), `core/operator_settings.py`(`billing_interval_s`), `core/dependencies.py`(`build_daily_usage_service`), `k8s/conftest.py`의 `_OPERATOR_ENV_NAMES`(설정이 생기는 작업에서 함께 넣는다). 테스트: `test_daily_usage_service.py`(가짜 저장소는 이 파일 안에 둔다. 반복·끝 조건·첫 배치 None·중간 배치 None·결과 합산·실패 전파), `test_operator_settings.py`, `test_dependencies.py` — 선행: T3(조립 `build_daily_usage_service`가 저장소를 쓴다. 서비스는 T2의 `DailyUsageBatch`만 쓴다)
- [x] T6 [component-billing-daily] operator 진입점: `operators/billing_handlers.py`(`run_daily_usage_aggregation`), `operators/main.py`(백그라운드 태스크 목록 `MEMO_BACKGROUND_TASKS`, startup에서 집계 태스크 시작, cleanup에서 모두 취소·대기 후 엔진 닫기). 테스트: `test_billing_handlers.py`(첫 회차 바로, 실패 뒤 다음 주기, 로그 수준, 잠금 실패 디버그 로그, 취소 전파). operator `main.py`는 단위 테스트가 없으므로(테스트는 `main`을 import하지 않는다) 기존 클러스터 테스트 `k8s/test_workspace_metering.py`로 operator가 뜨고 내려가는지, 집계 행이 생기는지 확인한다 — 선행: T5
- [x] T7 [component-billing-daily] 문서: `backend/CLAUDE.md` 고유 모듈(새 모듈 넷, 레이어 규칙의 예외에 `models/` 순수 함수, `db_tables.py`·`usage_segment_repository.py`·`operators/main.py` 줄 수정), `README.md` 환경 변수(`OPERATOR_BILLING_INTERVAL_S`), `docs/design-notes.md`와 "한눈에 보기", `docs/roadmap.md` 현재 상태, 구현 중 컬럼이 달라졌으면 `docs/overview.md` 데이터 모델, `implement.md` 완료 체크리스트 — 선행: T6

## 변경: 코드 리뷰 (workspace 잠금)
- [x] T8 [component-billing-daily] 집계가 대상 workspace 잠금을 쥔 뒤 다시 읽기: `usage_segment_repository.py`(`lock_workspace` 공개), `daily_usage_repository.py`, 통합 테스트(결정적 경합), `docs/design-notes.md` 18절·`backend/CLAUDE.md` 저장소 줄 — 선행: T7
