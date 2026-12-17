# TASK: component-operator-tenant

경로는 `backend/` 기준이다(`deploy/`·`docs/`는 루트).

## 실행 흐름
1. (순차) T1
2. (병렬) T2, T3
3. (순차) T4
4. (순차) T5
5. (병렬) T6, T7
6. (순차) T8
7. (순차) T9

병렬 단계도 작업 확인을 받으며 하나씩 진행한다.

## 작업
- [x] T1 [component-operator-tenant] 모델·설정과 kopf 의존성 — 선행: 없음
  - `uv add kopf`
  - `models/tenant_models.py`: `Tenant.uid`·`deleting`, `TenantReason`, `MAX_WORKSPACES_PER_USER`. 기존 가짜 본문에 uid 추가
  - `models/k8s_names.py`: `is_label_key`, `is_label_value`
  - `core/operator_settings.py`: `OperatorSettings`, `load_operator_settings`
  - 테스트: `test_tenant_models.py`, `test_tenant_repository.py`(가짜 본문에 uid만), `test_k8s_names.py`, `test_operator_settings.py`
  - `uid` 필수화로 `Tenant`를 만드는 다른 테스트가 깨지지 않는지 전체 단위 테스트와 `-m k8s`의 저장소 테스트를 돌린다
- [ ] T2 [component-operator-tenant] 유저 네임스페이스 리소스 매니페스트 — 선행: T1
  - `services/tenant_manifests.py`: `build_tenant_manifests`(Namespace, ResourceQuota, LimitRange, NetworkPolicy, RoleBinding)
  - 테스트: `test_tenant_manifests.py`
- [ ] T3 [component-operator-tenant] 하위 리소스 래퍼와 status 쓰기 — 선행: T1
  - `services/k8s_service.py`: `get_namespace`, `apply`(typed API + apply content type), `quota_counts_workspaces`, `K8sTransientError`·`K8sRejectedError` 변환
  - `repository/tenant_repository.py`: `patch_status`
  - 테스트: `test_k8s_service.py`, `test_tenant_repository.py`(`patch_status`)
  - 동작 확인: k3d에 관리자 권한으로 네임스페이스 하나를 apply·조회·삭제해 본다(테스트 이름 규칙 `user-t*`)
- [ ] T4 [component-operator-tenant] Tenant 반영 판단 — 선행: T2, T3
  - `services/tenant_service.py`: `TenantService.reconcile`, `ReconcileOutcome`
  - `core/dependencies.py`: `build_tenant_service`
  - 테스트: `test_tenant_service.py`(SPEC 상태 표·에러 표의 줄마다), `test_dependencies.py`
- [ ] T5 [component-operator-tenant] operator 엔트리포인트·handler와 권한 — 선행: T4
  - `operators/main.py`(kopf 설정, startup·cleanup), `operators/tenant_handlers.py`(타이머 handler, 등록 함수)
  - `deploy/rbac/operator.yaml`, `deploy/k3d/install.sh` 다시 실행
  - 테스트: `test_tenant_handlers.py`(타이머를 `interval`·`backoff=retry_s`로 등록하는지 포함)
  - 동작 확인: 로컬에서 실행 명령으로 operator를 띄워 `t*` Tenant가 `Ready`가 되는지, 타이머 첫 실행과 `TemporaryError` delay(네임스페이스를 지워 `Pending`을 만든다)를 실측. `backoff`는 관리자 권한 실행으로는 예외를 낼 방법이 없어, 등록 인자 단위 테스트와 kopf 소스 확인으로 갈음한다
- [ ] T6 [component-operator-tenant] operator 클러스터 테스트 — 선행: T5
  - `tests/k8s/conftest.py`: `operator_process`(서비스 계정 토큰 kubeconfig, liveness 대기, 출력 파일), 정리 규칙과 finalizer 정리 헬퍼
  - `tests/k8s/test_operator_tenant.py`: 10초 안 `Ready`와 리소스 값, kopf 설정 결과, 되돌리기, 네임스페이스 삭제 → `Pending` → `Ready`, `namespace_conflict`, 삭제
- [ ] T7 [component-operator-tenant] 권한 클러스터 테스트 — 선행: T5
  - `tests/k8s/conftest.py`: `operator_sa_client`(operator 서비스 계정 가장)
  - `tests/k8s/test_rbac.py`: API 계정 Secret `get`(관리자 권한으로 RoleBinding을 apply한 네임스페이스만), operator 계정 거절
- [ ] T8 [component-operator-tenant] NetworkPolicy 클러스터 테스트 — 선행: T6(정리 규칙을 `tests/k8s/conftest.py`에서 넓힌다)
  - `tests/k8s/test_network_policy.py`: busybox 서버·출처 Pod 넷, 막힘·통과 재확인
  - 실행 시간을 재고 1분을 넘으면 따로 돌릴 수 있게 나눈다
- [ ] T9 [component-operator-tenant] 문서 갱신 — 선행: T8
  - `README.md`(실행 명령, 환경 변수, operator 둘 주의), `backend/CLAUDE.md` 고유 모듈, 루트 `CLAUDE.md` `deploy/` 줄
  - `docs/roadmap.md` 체크, `docs/design-notes.md` 설계 기록·이력서 요약
