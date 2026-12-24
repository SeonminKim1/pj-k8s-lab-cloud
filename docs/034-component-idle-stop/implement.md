# IMPLEMENT: component-idle-stop

## 진행 기록
- ▶ 1단계 (병렬) T1, T3 시작 — 모델·설정 기반과 판정 순수 함수. 하나씩 진행한다.
- ✔ T1 완료 — `Workspace.resource_version`·`idle_stopped_generation`(ASCII 숫자만)·`idle_stopped`, 설정 `idle_timeout_s`·`notebook_endpoint`(scheme·호스트만), 가짜 저장소 `put` 확장, `aiohttp` 명시. pytest 1110 통과
- ✔ T3 완료 — `services/notebook_activity.py`(`judge_status`·`judge_kernels`). 판정 표의 행마다 38개 테스트(실측 응답 모양). pytest 1148 통과
- ■ 1단계 완료 — 다음: 2단계 T2(저장소 `stop_idle`)
- ▶ 2단계 (병렬) T2, T4, T6 시작 — 조건부 patch, 노트북 클라이언트, metering 사유. 하나씩 진행한다.
- ✔ T2 완료 — `WorkspaceRepository.stop_idle`(본문 `metadata.resourceVersion`이 조건, 409·404 → False, 빈 resourceVersion은 거절), 가짜 저장소 `stop_idle`·`set_desired_state`가 resourceVersion을 올림. 단위 3개, 클러스터 1개(낡은 resourceVersion → False·CR 그대로, 맞으면 generation +1·annotation = generation). 본문에서 resourceVersion을 빼면 클러스터 테스트가 실패함을 확인. pytest 1151, `-m k8s` 해당 파일 8 통과
- ✔ T4 완료 — `services/notebook_service.py`(`NotebookService.get_json`, `notebook_url`), `build_notebook_session()`(쿠키 저장 안 함·`trust_env=False`·압축 안 풂), `FakeNotebookService`. 로컬 `aiohttp.web` 서버로 16개 테스트. 리다이렉트·쿠키·크기·content-type·`no_track_activity`·`Host`·깊은 중첩·압축·본문 흘리기 시간 초과를 각각 되돌리면 테스트가 실패함을 확인. 독립 리뷰 반영(아래 "spec과 달라진 점"). pytest 1168 통과
- ✔ T6 완료 — `WorkspaceMeteringService.record`가 phase `Stopped`이고 `workspace.idle_stopped`면 끝 사유를 `idle`로 닫는다(끝 시각 규칙은 그대로). 테스트 5개(annotation 일치 → `idle`, 어긋남·없음 → `stopped`, 이전 phase가 이미 `Stopped`여도 `idle`, `Failed`면 `failed`). DB 제약은 이미 `idle`을 받는다(0002). 조건을 빼거나 phase 조건을 지우면 테스트가 실패함을 확인. pytest 1173 통과
- ✔ T5 완료 — `services/workspace_idle_service.py`(`WorkspaceIdleService.check`: status → 필요할 때만 kernels → 다시 읽어 uid·정리 중·generation·desiredState 확인 → 다시 읽은 resourceVersion으로 `stop_idle`, annotation = generation + 1). 형식이 틀린 응답만 여기서 경고(받지 못한 것은 노트북 클라이언트가 경고). 쿠버네티스 예외는 올린다. 테스트 19개, 확인 조건·resourceVersion·annotation 값·커널 조회 조건·설정 사용을 하나씩 빼면 테스트가 실패함을 확인. 독립 리뷰: 결함 없음, nit 반영(가짜 `stop_idle`이 빈 resourceVersion 거절, 판정 중 중지 → 시작 테스트, spec "대가" 두 줄). pytest 1192 통과
- ■ 2단계 완료(T2, T4, T6)와 T5 완료 — 다음: T7(반영 연결과 조립)
- ✔ T7 완료 — 반영 서비스가 생성자로 `idle`을 받고, `_render`가 토큰을, `_record`가 phase를 함께 돌려준다. 결과가 `GONE`이 아니고 phase `Running`·토큰 있음(`Tenant` Ready)·notebook(`IDLE_CHECK_TYPES`)이면 `idle.check`. 예외는 `Exception`만 잡아 일시적이면 경고, 그 밖은 스택 에러(반영 결과·status·구간 그대로). 조립: `build_notebook_service`·`build_workspace_idle_service`, `build_workspace_reconcile_service(notebook_session=)`, operator startup이 세션을 만들어 memo에 두고 cleanup이 닫는다. `FakeIdleService`. 반영 테스트 12개 추가(트리거 각 조건, 새 토큰, GONE, 지원 안 하는 타입, 예외 두 수준, 취소 전파), 조립 테스트 확장. 조건을 하나씩 빼면 테스트가 실패함을 확인. pytest 1204 통과
- ✔ T8 완료 — `k8s/conftest.py`(`OPERATOR_NOTEBOOK_ENDPOINT` 공통, 새 환경 변수 둘을 개발자 셸에서 막음), `k8s/test_workspace_idle.py`(유휴 20초: 그냥 두면 `Stopped`·annotation = generation·구간 `idle` → 다시 시작하면 새 구간, 유저 중지는 `stopped` / 출력 없는 busy 셀 동안 40초 안 멈춤, 끝나면 멈춤 / `/api/contents` 5초마다면 안 멈춤). 커널 판정을 늘 유휴로 바꾸면 busy 테스트가 실패함을 확인. `pytest -m k8s` 103 통과(9분 21초). `deploy/install.sh local`(클러스터 안 operator, Service 주소, local overlay 유휴 60초로 잠깐 바꿈): 가입 → 생성 → Running 13:29:55(마지막 활동 13:29:50) → 13:30:53 `stopped`, operator info 로그 "유휴 자동 중지", DB 구간 `idle`. 노트북 응답 경고 없음. 확인용 workspace를 지우고 overlay를 되돌려 다시 배포(유휴 기본 1800)
- ✔ T9 완료 — 루트 `CLAUDE.md`(개요, `desiredState`를 operator도 유휴 중지에서만 바꿈, operator 권한 근거의 노트북 응답 예외), `backend/CLAUDE.md` 고유 모듈(새 모듈 셋과 바뀐 다섯), `deploy/rbac/operator.yaml` 주석(새 권한 없음), `getting-started.md` 환경 변수 둘, 016 넘기는 규칙, `design-notes.md` 5.7 구현·35절(넷)·한눈에 보기 세 줄, `roadmap.md`(체크, 후속 `api-workspace-idle-reason`·`ui-workspace-idle-reason`, 현재 상태), `overview.md` Tier 2, README(핵심 기능·상태 그림)
- ■ 모든 작업 완료

## spec과 달라진 점
- T4 독립 리뷰로 "노트북 응답은 믿지 않는다" 표에 두 가지를 더했다(spec 갱신함).
  - 압축을 요청하지 않고 풀지 않는다. aiohttp 3.14.5도 압축 해제 크기를 묶지만 라이브러리 내부 동작에 기대지 않는다.
  - 64KiB 안의 깊은 중첩 배열은 `json.loads`가 `RecursionError`를 내므로 JSON 아님으로 본다.
- T5 독립 리뷰로 spec "대가"에 두 줄을 더했다(유휴 patch 직후의 유저 중지는 `idle`로 남음, 아주 빠른 중지 → 시작 직후 다시 멈출 수 있음). 동작은 바꾸지 않았다.
- T7: 트리거의 "apply 거절 없음"은 코드에 따로 두지 않았다. 거절이 있으면 상태 표 2행으로 phase가 늘 `Failed`라 `Running` 조건에 들어 있다(조건을 따로 두면 테스트로 지킬 수 없는 중복이다). 동작은 spec 그대로다.

## 완료 체크리스트
- [x] `uv run ruff check .`·`uv run ruff format .` 통과
- [x] 레이어 규칙 준수(새 `ErrorEnum` 없음)
- [x] spec의 정상·에러 케이스를 직접 실행해 확인(클러스터 테스트, `install.sh local` 배포 operator)
- [x] `uv run pytest`, `uv run pytest -m k8s` 통과
- [x] 이번 변경으로 틀려진 문서를 고침
- [x] task.md 체크리스트 모두 완료

## 메모
- `/code-review` 반영(nit 5건): 구간 기록 재시도(`PENDING`)면 유휴 확인을 건너뜀, 초 설정 상한 1년(큰 값의 `timedelta` 넘침을 시작 때 막음), spec "상태 변경" 표의 `/api/kernels` 문장 바로잡음, rbac의 tenants 주석에 잘못 붙은 유휴 중지 문구 제거, daemon 종료 대기에 노트북 요청 2번(5초씩)을 더함. 앞의 둘은 변이로 테스트가 잡는 것을 확인. pytest 1209 통과
