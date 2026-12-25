# IMPLEMENT: component-metering

## 진행 기록
- ▶ 1단계 (병렬) T1, T2 시작 — 시각 입력·설정·DB 오류 분류 기반과 저장소 열기 규칙
- ✔ T1 완료 — `Workspace.deletion_timestamp`, `PodState.ready_changed_at`·`created_at`, `OPERATOR_USAGE_SWEEP_INTERVAL_S`(반영 주기 × 2 이상), `is_transient_db_error`. `uv run pytest` 통과
- ✔ T2 완료 — 저장소 `open` 열기 규칙(`deleted`면 None, 마지막 끝 이전 시작은 `max(관찰, 마지막 끝)`). 통합 50개 통과, 동시성 30회 반복 실패 없음, `deleted` 확인을 끄면 새 테스트 2개가 실패함
- ■ 1단계 완료 — 다음: 2단계 T3 (metering 서비스)
- ▶ 2단계 T3 시작 — 반영 결과로 구간을 열고·확인하고·닫는 판단, 삭제 닫기, 고아 구간 훑기
- ✔ T3 완료 — `workspace_metering_service.py`(순수 함수 `ready_start`·`end_time`), `FakeUsageSegmentRepository`. 단위 41개 추가, `uv run pytest` 통과
- ■ 2단계 완료 — 다음: 3단계 T4 (반영 연결과 operator의 DB 연결)
- ▶ 3단계 T4 시작 — 반영 끝·삭제 끝에 구간 기록을 붙이고 operator가 DB에 붙는다
- ✔ T4 완료 — 반영 서비스·삭제 handler·조립·startup DB 확인. `uv run pytest` 882개 통과. 잘못된 `DATABASE_URL`이면 operator가 `configure` 실패로 끝나고(exit 1), 개발 DB면 시작함을 직접 실행해 확인
- ■ 3단계 완료 — 다음: 4단계 T5 (클러스터 테스트 DB), T6 (훑기 진입점)
- ▶ 4단계 T5 시작 — operator가 DB 없이 뜨지 않으므로 클러스터 테스트의 operator를 테스트 DB에 붙인다
- ✔ T5 완료 — 테스트 DB 준비를 `tests/pg_test_db.py`와 세션 fixture `pg_schema`(`tests/conftest.py`)로 옮기고, `operator_process`가 `DATABASE_URL`=테스트 DB를 넘긴다. 기본 882, 통합 50, 클러스터 91개 통과(약 4분 20초). 테스트 DB에 operator가 남긴 구간(deleted 4, failed 6, interrupted 2, stopped 3, 열림 1)으로 연결을 확인. `backend/CLAUDE.md`의 conftest 항목은 T8에서 고친다
- ✔ T6 완료 — `operators/usage_handlers.py`(`run_usage_sweep`), startup이 태스크로 띄우고 cleanup이 취소·대기. 단위 2개, `uv run pytest` 884개 통과. 테스트 DB에 오래된 고아 구간을 넣고 operator를 띄워 약 1초 뒤 `interrupted`(끝 = 마지막 확인)로 닫힘을 직접 확인
- ■ 4단계 완료 — 다음: 5단계 T7 (metering 클러스터 테스트)
- ▶ 5단계 T7 시작 — PRD 완료 기준을 실제 클러스터와 테스트 DB로 확인
- ✔ T7 완료 — `tests/k8s/test_workspace_metering.py` 5개(생성·중지·재시작·삭제, operator 꺼진 사이 Pod 교체, Quota 초과 Failed와 회복, 시작 때 고아 구간 훑기, DB 없으면 operator 종료). operator를 껐다 켜려고 `conftest.py`의 실행부를 `run_operator`로 뺐다. 이 모듈 5 passed(77초), 클러스터 전체 96 passed(5분 35초)
- ■ 5단계 완료 — 다음: 6단계 T8 (문서)
- ▶ 6단계 T8 시작
- ✔ T8 완료 — `backend/CLAUDE.md` 고유 모듈, README(환경 변수, 클러스터 테스트에 PostgreSQL 필요), `docs/design-notes.md` 17절과 "한눈에 보기", `docs/roadmap.md`
- ■ 6단계 완료 — 모든 작업 완료

## spec과 달라진 점
- (코드 리뷰) 구간 기록 실패 중 일시적 DB 오류만 `PENDING`으로 곧 다시 하고, 그 밖의 실패는 원래 결과(주기)를 지킨다. 다시 해도 같은 실패가 2초마다 반영 전체와 스택 로그를 되풀이했다. spec "에러/재시도 처리"를 고쳤다.
- PRD 완료 기준 "삭제하면 deleted로 닫힌 뒤 CR이 사라진다"는 CR이 사라진 뒤 구간이 deleted로 닫혀 있는지로 확인한다. 순서는 finalizer 구조가 지킨다(닫기가 실패하면 finalizer가 남는 것은 단위 테스트가 본다).
- 훑기 전체의 실패 로그: PLAN은 "경고"였지만, 일시적 오류(DB·쿠버네티스 연결)만 경고이고 그 밖은 스택을 담은 에러다. 반영 중 구간 기록 실패와 같은 기준이다.
- 지워지는 중인 Pod는 부르는 쪽이 아니라 `record` 안에서 거른다(PLAN은 부르는 쪽). 판단을 한곳에 둔다.
- `is_transient_db_error`에 풀 대기 타임아웃(`sqlalchemy.exc.TimeoutError`)을 더했다. 다시 하면 될 수 있는 오류인데 `OperationalError`의 하위 클래스가 아니다(spec "에러/재시도 처리" 수정).

## 완료 체크리스트
- [x] 확인 명령의 lint·format 통과 — ruff check·format 통과
- [x] 레이어 규칙·에러 표현 준수 — 판단은 `services/`, operator 층은 반복·로그 수준만. 새 HTTP API·`ErrorEnum` 없음
- [x] spec의 정상 케이스와 에러 케이스를 직접 실행해 확인 — HTTP API가 없어 Swagger 대신 operator를 직접 실행했다. 잘못된 DB URL이면 종료(exit 1), 오래된 고아 구간이 시작 약 1초 뒤 닫힘. 클러스터 테스트 5개가 같은 것을 고정한다
- [x] 확인 명령의 테스트 통과 — 기본 884, `-m integration` 50, `-m k8s` 96 통과
- [x] 스택의 추가 완료 항목 — 해당 없음(API가 바뀌지 않아 `/redoc` 변화 없음)
- [x] README 등 관련 문서 갱신 — API 표는 변화 없음. 환경 변수 표, operator 설명, 클러스터 테스트 절을 고침
- [x] task.md 체크리스트 모두 완료 — T1~T8
