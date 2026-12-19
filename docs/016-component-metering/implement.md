# IMPLEMENT: component-metering

## 진행 기록
- ▶ 1단계 (병렬) T1, T2 시작 — 시각 입력·설정·DB 오류 분류 기반과 저장소 열기 규칙
- ✔ T1 완료 — `Workspace.deletion_timestamp`, `PodState.ready_changed_at`·`created_at`, `OPERATOR_USAGE_SWEEP_INTERVAL_S`(반영 주기 × 2 이상), `is_transient_db_error`. `uv run pytest` 통과

## spec과 달라진 점
- `is_transient_db_error`에 풀 대기 타임아웃(`sqlalchemy.exc.TimeoutError`)을 더했다. 다시 하면 될 수 있는 오류인데 `OperationalError`의 하위 클래스가 아니다(spec "에러/재시도 처리" 수정).
