# TASK: component-operator-workspace

경로는 `backend/` 기준이다(`deploy/`·`docs/`는 루트).

## 실행 흐름
1. (순차) T1
2. (순차) T2
3. (순차) T3
4. (순차) T4
5. (순차) T5
6. (순차) T6
7. (순차) T7
8. (순차) T8

앞 작업이 만든 타입·함수를 바로 다음 작업이 쓰므로 모두 순차다.

- 각 작업의 확인 명령은 기본 `uv run pytest`(클러스터 테스트 제외)다. T5부터 operator가 workspace를 반영하므로 T7을 끝내기 전까지 `test_workspace_api.py`는 깨질 수 있다. 그래서 T5·T6에서는 `-m k8s` 전체를 돌리지 않고 해당 파일만 돌린다.

## 작업
- [x] T1 [component-operator-workspace] 사유 코드·설정·PSA 라벨 — 선행: 없음
  - `models/workspace_models.py`: `WorkspaceReason`
  - `core/operator_settings.py`: `unschedulable_timeout_s`(`WORKSPACE_UNSCHEDULABLE_TIMEOUT_S`)
  - `repository/k8s_common.py`: 403 문구 상수를 옮기고 `workspace_repository.py`가 가져다 쓴다
  - `models/k8s_names.py`·`services/tenant_manifests.py`: PSA 라벨 키 상수, Namespace에 `enforce: restricted`
  - 테스트: `test_workspace_models.py`, `test_operator_settings.py`, `test_tenant_manifests.py`, 기존 `test_workspace_repository.py` 통과
- [x] T2 [component-operator-workspace] 하위 리소스 래퍼 확장과 status 쓰기 — 선행: T1
  - `services/k8s_service.py`
    - `apps` 주입, PVC·Deployment·Service apply, Strict 필드 검증
    - 관찰 결과 타입 `PodState`·`ReplicaSetState`(tenant의 `NamespaceState`처럼 래퍼에 둔다. 상태 계산 모듈이 이것을 가져다 쓴다)
    - `get_owner_uids`·`delete`(`ignore_statuses`)·`get_deployment_replicas`·`list_pods`·`list_replica_sets`
    - `status unknown for quota` → 일시적, `quota_exceeded` 속성, `is_transient_error`
  - `repository/workspace_repository.py`: `patch_status`
  - `core/dependencies.py`: `build_k8s_service`로 조립을 뽑는다(tenant 조립도 이것을 쓴다)
  - 테스트: `test_k8s_service.py`, `test_workspace_repository.py`, `test_dependencies.py`
  - 동작 확인: k3d에 관리자 권한으로 `user-t*` 네임스페이스의 Service 하나를 apply·소유 확인·uid precondition 삭제해 본다(precondition이 어긋나면 409인지 실측). Strict 필드 검증이 tenant apply를 깨지 않는지 `uv run pytest -m k8s tests/k8s/test_operator_tenant.py`로 바로 확인한다
- [x] T3 [component-operator-workspace] 상태 계산 순수 함수 — 선행: T2
  - `services/workspace_status.py`: `WorkspaceObservation`, `compute_status`
  - 테스트: `test_workspace_status.py`(상태 표·실패 신호 표의 행마다, 우선순위, 경계)
- [x] T4 [component-operator-workspace] Workspace 반영·삭제 판단 — 선행: T3
  - `services/workspace_reconcile_service.py`: `reconcile`(처리 흐름 0~6단계, `observedGeneration` 규칙), `cleanup`(소유한 것만)
  - `core/dependencies.py`: `build_workspace_reconcile_service`
  - 테스트: `test_workspace_reconcile_service.py`(흐름, `Tenant` 게이트, 거절 코드별 처리, 같으면 쓰지 않음, `cleanup`), `test_dependencies.py`
- [x] T5 [component-operator-workspace] handler 등록과 권한 — 선행: T4
  - `operators/workspace_handlers.py`: `reconcile_once`, daemon(깨우기 대기), event handler, delete handler, 등록 함수
  - `operators/tenant_handlers.py`: 일시적 오류 판정을 `is_transient_error`로
  - `operators/main.py`: 조립·등록
  - `deploy/rbac/operator.yaml`, `deploy/k3d/install.sh` 다시 실행
  - 테스트: `test_workspace_handlers.py`, `test_tenant_handlers.py`
  - 동작 확인: 로컬에서 operator를 띄워 `t*` workspace가 `Running`이 되는지, 중지가 몇 초 안에 반영되는지, `kubectl delete`가 끝나는지 실측. 첫 이미지 받기 시간을 잰다
- [x] T6 [component-operator-workspace] workspace operator 클러스터 테스트 — 선행: T5
  - `tests/k8s/conftest.py`: `OPERATOR_ENV_OVERRIDES`(`request.module`), 걸러 낼 환경 변수에 새 설정, 정리 헬퍼가 `user-t*`·`t*-client`의 `Workspace` finalizer도 뗌
  - `tests/k8s/test_operator_workspace.py`: PLAN 시나리오 1~7
  - `workspaces/finalizers` 권한이 필요하면 여기서 `operator.yaml`에 더한다
  - 실행 시간을 잰다
- [x] T7 [component-operator-workspace] 기존 클러스터 테스트 회귀 — 선행: T6(같은 `conftest.py`를 쓴다)
  - `tests/k8s/test_workspace_api.py`: 삭제 대기 60초, HOLD finalizer만 더하고 빼기, 개수 한도 테스트에서 Pod가 뜨는 것을 받아들임
  - `tests/k8s/test_network_policy.py`: 테스트 Pod에 `seccompProfile`
  - `uv run pytest -m k8s` 전체를 돌린다(Strict 필드 검증이 tenant apply에 주는 영향 포함)
- [x] T8 [component-operator-workspace] 문서 갱신 — 선행: T7
  - `backend/CLAUDE.md` 고유 모듈(`k8s_service.py` 항목: kind 표 셋, 일시적 오류에 Quota 준비 전 403), 루트 `README.md` operator 환경 변수 표
  - `docs/roadmap.md` 체크, `docs/design-notes.md` 설계 기록·"한눈에 보기"

## 변경: 2026-12-18 Strict 필드 검증 제외
- T2의 "Strict 필드 검증"과 "Strict가 tenant apply를 깨지 않는지 확인", T7의 "Strict 영향 포함"은 하지 않는다(plan 변경 섹션). T2에서는 PSA 라벨과 생성자 변경을 확인하려고 tenant 클러스터 테스트를 그대로 돌린다.

## 변경: 2026-12-18 중지 예외(코드 리뷰)
- [x] 중지 예외: `_apply_stop`과 단위 테스트(spec "처리 흐름" 3단계, plan 변경 섹션)
