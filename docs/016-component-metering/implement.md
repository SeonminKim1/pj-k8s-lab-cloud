# IMPLEMENT: component-metering

## 진행 기록
- ▶ 1단계 (병렬) T1, T2 시작 — 시각 입력·설정·DB 오류 분류 기반과 저장소 열기 규칙
- ✔ T1 완료 — `Workspace.deletion_timestamp`, `PodState.ready_changed_at`·`created_at`, `OPERATOR_USAGE_SWEEP_INTERVAL_S`(반영 주기 × 2 이상), `is_transient_db_error`. `uv run pytest` 통과
- ✔ T2 완료 — 저장소 `open` 열기 규칙(`deleted`면 None, 마지막 끝 이전 시작은 `max(관찰, 마지막 끝)`). 통합 50개 통과, 동시성 30회 반복 실패 없음, `deleted` 확인을 끄면 새 테스트 2개가 실패함
- ■ 1단계 완료 — 다음: 2단계 T3 (metering 서비스)
- ▶ 2단계 T3 시작 — 반영 결과로 구간을 열고·확인하고·닫는 판단, 삭제 닫기, 고아 구간 훑기
- ✔ T3 완료 — `workspace_metering_service.py`(순수 함수 `ready_start`·`end_time`), `FakeUsageSegmentRepository`. 단위 41개 추가, `uv run pytest` 통과
- ■ 2단계 완료 — 다음: 3단계 T4 (반영 연결과 operator의 DB 연결)

## spec과 달라진 점
- 지워지는 중인 Pod는 부르는 쪽이 아니라 `record` 안에서 거른다(PLAN은 부르는 쪽). 판단을 한곳에 둔다.
- `is_transient_db_error`에 풀 대기 타임아웃(`sqlalchemy.exc.TimeoutError`)을 더했다. 다시 하면 될 수 있는 오류인데 `OperationalError`의 하위 클래스가 아니다(spec "에러/재시도 처리" 수정).
