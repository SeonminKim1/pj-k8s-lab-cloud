# TASK: component-operator-reconcile

경로는 모두 `backend/` 기준이다. 테스트 케이스는 `plan.md` "테스트" 표를 따른다. 작업마다 끝나면 독립 리뷰를 거친 뒤 작업 확인을 받는다. 이슈 트래커는 설정돼 있지 않아 연동하지 않는다.

## 실행 흐름
1. (순차) T1
2. (병렬) T2, T3, T4, T5, T6
3. (병렬) T7, T8
4. (순차) T9
5. (순차) T10
6. (순차) T11
7. (순차) T12
8. (순차) T13

병렬 단계도 작업 확인은 하나씩 받는다(`process.md` "작업 확인").

## 작업
- [ ] T1 [component-operator-reconcile] 모델과 operator 설정 — 선행: 없음
  - `models/job_models.py`: `JobFailureReason`, `Job.reason` 타입
  - `schemas/job_response.py`: `reason` 타입·설명·example
  - `models/k8s_observations.py`: 관찰 모델(`PodObservation`, `ReplicaSetObservation`, `QuotaObservation`, `ApplyResult`, `WatchEvent`)
  - `core/operator_settings.py`: 환경 변수 읽기·검증
  - 테스트: `test_job_models.py`(reason 값), `test_job_router.py`·`test_openapi.py`(응답 reason enum), `test_operator_settings.py`
- [ ] T2 [component-operator-reconcile] job 저장소의 operator용 조회·갱신 — 선행: T1
  - `repository/job_repository.py`: `find_by_id`, `find_active_ids`, `find_active_ids_by_owner`, `find_changed_since`, `max_updated_at`, `update_status`, `idx_updated_at`
  - `tests/fakes.py`의 `FakeJobRepository`에 같은 메서드
  - 테스트: `tests/integration/test_job_repository.py`(`uv run pytest -m integration`)
- [ ] T3 [component-operator-reconcile] 상태 판단 순수 함수 — 선행: T1
  - `services/job_status.py`: `is_alive`, `has_ready_pod`, `decide_replicas`, `pod_failure_reason`, `compute_status`
  - 테스트: `test_job_status.py`(상태 표 8행, replicas 표 5행, 실패 신호 표, 시간 경계, 수량 비교)
- [ ] T4 [component-operator-reconcile] 유저 네임스페이스 매니페스트 — 선행: T1
  - `services/tenant_manifests.py`: `build_tenant_manifests`
  - 테스트: `test_tenant_manifests.py`
- [ ] T5 [component-operator-reconcile] 쿠버네티스 래퍼: 접속·apply·조회·에러 분류 — 선행: T1
  - `core/k8s_client.py`: in-cluster → kubeconfig, `ApiClient`
  - `services/k8s_service.py`: 내부 예외 3종, `apply`, `get_labels`, `list_job_pods`, `list_job_replica_sets`, `get_user_quota`, 모든 호출에 `_request_timeout`
  - 테스트: `test_k8s_service.py`(분류표 전체, 관찰 모델 변환, 타임아웃 인자)
- [ ] T6 [component-operator-reconcile] 작업 큐와 백오프 — 선행: 없음
  - `core/work_queue.py`: job ID 중복 제거, 처리 중 재등록
  - `core/backoff.py`: 1초 → 최대 60초, 리셋
  - 테스트: `test_work_queue.py`, `test_backoff.py`
- [ ] T7 [component-operator-reconcile] 쿠버네티스 래퍼: Watch와 실제 클러스터 테스트 — 선행: T5
  - `services/k8s_service.py`: `watch_once`(`timeout_seconds`, bookmark, 410 두 경로, 마지막 resourceVersion)
  - `pyproject.toml`: `cluster` 마커, 기본 실행에서 제외
  - 테스트: `test_k8s_service.py`(가짜 `Watch`), `tests/cluster/test_k8s_service.py`(k3d: apply, 라벨 조회, 관찰, Quota 거절 분류, Watch 이벤트 수신). `uv run pytest -m cluster`. 테스트 네임스페이스와 ResourceQuota는 테스트 안에서 직접 만든다(T4에 의존하지 않는다)
- [ ] T8 [component-operator-reconcile] 한 job 맞추기 — 선행: T2, T3, T4, T5
  - `services/reconcile_service.py`: 처리 흐름 1~7단계, 네임스페이스 준비 기억, `forget_tenants`
  - `tests/fakes.py`: `FakeK8sService`(apply·조회 메서드. `watch_once`는 T10)
  - 테스트: `test_reconcile_service.py`
- [ ] T9 [component-operator-reconcile] 실행 루프: 작업자·폴링·resync — 선행: T6, T8
  - `services/operator_service.py`: 작업자(처리 중 예외가 다른 job을 막지 않음), 폴링(기준 시각·5초 겹침·같은 `(ID, updated_at)` 제외), resync(기억 비우기, 전체 넣기)
  - 테스트: `test_operator_service.py`(폴링·resync·작업자)
- [ ] T10 [component-operator-reconcile] 실행 루프: Watch 스레드·dispatcher·종료 — 선행: T7, T9
  - `services/operator_service.py`: Watch 스레드 함수(백오프, 410, 정상 종료 뒤 이어 붙이기, `stop`), dispatcher(ResourceQuota → 유저 job 전체), `run`과 종료
  - `tests/fakes.py`: `FakeK8sService.watch_once`
  - 테스트: `test_operator_service.py`(Watch 부분)
- [ ] T11 [component-operator-reconcile] 엔트리포인트 — 선행: T10
  - `core/dependencies.py`: `build_k8s_service`, `build_reconcile_service`, `build_operator_service`
  - `src/operator_main.py`: 기동 순서, 신호 처리, 로깅
  - 테스트: `test_dependencies.py`(조립), 기동 실패(설정 오류)
- [ ] T12 [component-operator-reconcile] k3d에서 완료 기준 확인 — 선행: T11
  - PRD 완료 기준을 차례로 확인하고 `implement.md`에 기록한다: 생성 → running, 중지·재시작(PVC 유지), 한도 초과 → `failed` → 회복(Quota 환경 변수를 낮춰서), 이름 충돌 → `pending`, Pod 삭제 → `pending` → `running`, operator 재시작 뒤 resync, 다른 네임스페이스에서 접근 차단
  - 확인 중 나온 버그는 이 작업에서 고치고 테스트를 더한다
- [ ] T13 [component-operator-reconcile] 문서 갱신 — 선행: T12
  - `README.md`: operator 실행 방법(k3d), 환경 변수, `cluster` 테스트 실행
  - `backend/CLAUDE.md` 고유 모듈, `docs/overview.md` 3장(operator 엔트리포인트)
  - `docs/design-notes.md`(변경 감지 세 방법, ReplicaSet 재시도 간격과 operator 한도 확인, 상태를 매번 다시 계산, ReplicaSet 조건, 이력서 요약), `docs/roadmap.md` 완료 표시
