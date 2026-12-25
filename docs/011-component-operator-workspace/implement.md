# IMPLEMENT: component-operator-workspace

## 진행 기록
- ✔ T1 사유 코드·설정·PSA 라벨: `WorkspaceReason`, `WORKSPACE_UNSCHEDULABLE_TIMEOUT_S`, 403 문구 상수를 `k8s_common.py`로, 네임스페이스 PSA `restricted`. 사유 코드 길이를 CRD `maxLength`에서 읽어 비교하는 테스트를 더함(리뷰, `TenantReason` 포함)
- ✔ T2 래퍼 확장·`patch_status`·`build_k8s_service`: PVC·Deployment·Service apply·조회·소유 확인 삭제, Pod·ReplicaSet 관찰, `is_transient_error`, `quota_exceeded`. k3d 실측: uid precondition 불일치는 409이고 리소스가 남음, 맞는 uid면 지워짐, apply의 모르는 필드는 fieldValidation과 상관없이 500
- ✔ T3 상태 계산 `compute_status`: 상태 표 6행·실패 신호 6행과 우선순위, 시간 경계. 리뷰로 "replicas 0이 종료 전 Ready Pod보다 먼저" 테스트를 바로잡음
- ✔ T4 반영 서비스 `WorkspaceReconcileService`(`reconcile`·`cleanup`)와 `build_workspace_reconcile_service`. Tenant가 Ready가 아닐 때 다음 반영은 계산한 phase로 정한다(spec대로). Tenant 회복 뒤 밀린 spec 반영은 최대 한 주기 늦는 대가를 받아들임
- ✔ T5 handler 셋(`workspace_handlers.py`)과 operator 권한. tenant handler도 저장소의 원시 일시적 예외를 경고로 남긴다(`is_transient_error`). k3d 실측(operator 서비스 계정, `OPERATOR_RETRY_S=0.5`):
  - 생성 → `Running`: 157초(이미지 첫 받기 포함, 상한 180초 안). 이미지가 있을 때 다시 시작 → `Running`: 8초
  - 중지 → `Stopped`: 0.2초, Pod 사라짐 0.7초
  - `kubectl delete`(Background) → CR 사라짐 1.5초, 하위 리소스 0개
  - 노트북 이미지 크기 580MB(노드 `crictl images`)
  - operator 로그에 권한 거절·에러 없음. `workspaces/finalizers` 권한은 필요 없었다
  - 첫 받기 여유가 23초뿐이라 `deploy/k3d/install.sh`가 노트북 이미지를 모든 노드에 미리 받는다(6단계, 이미지 이름은 `NOTEBOOK_IMAGE`에서 읽음). 사용자 결정
- ✔ T6 `tests/k8s/test_operator_workspace.py`(시나리오 1~7, 8개)와 conftest 확장(모듈별 `OPERATOR_ENV_OVERRIDES`, 남은 Workspace의 kopf finalizer 정리). 8개 130초, tenant 테스트와 함께 14개 169초. 가장 긴 것: Quota 회복 32초, 주기 복원 32초. `workspaces/finalizers` 권한 없이 통과
- ✔ T7 기존 클러스터 테스트 회귀: `test_workspace_api.py`(삭제 대기 60초, HOLD finalizer만 더하고 빼기, 개수 한도 테스트의 Pod 허용), `test_network_policy.py`(seccompProfile). plan에 없던 것: `test_rbac.py`의 operator 거절 목록에 있던 Deployment create를 이번 기능이 허용하므로, 권한 표에 없는 동작(CR 만들기·지우기·update, Pod 지우기, Deployment update, ReplicaSet 지우기)으로 바꿨다. `-m k8s` 전체 79개 통과(331초), 끝난 뒤 테스트 네임스페이스는 Pod 종료를 기다려 약 1~2분 안에 모두 사라짐
- ✔ T8 문서: `backend/CLAUDE.md` 고유 모듈, README(operator 설명·환경 변수·이미지 미리 받기), `docs/roadmap.md` 체크, `docs/design-notes.md` 10장과 "한눈에 보기" 두 줄
- ✔ 코드 리뷰 반영: 중지(replicas 0)는 앞 리소스 거절·`Tenant` 미준비와 상관없이 Deployment에 반영한다(spec 3단계 중지 예외). 단위 테스트 6개 추가, 예외를 빼는 변이가 3개에 걸림

## spec과 달라진 점
- **apply의 Strict 필드 검증을 뺐다(T2 실측)**: server-side apply는 `fieldValidation`이 없음·Ignore·Warn·Strict 어느 값이든 스키마에 없는 필드를 500(`failed to create typed patch object`)으로 거절했다. Strict가 효과가 없어 붙이지 않는다. 이 500은 일시적 오류로 분류되므로 렌더러 단위 테스트가 지킨다. spec "상태 변경"을 고쳤다

## 완료 체크리스트
- [x] `uv run ruff check .`, `uv run ruff format .` 통과
- [x] 레이어 규칙 준수(판단은 `services/`, `operators/`는 반복·기다림·로그만)
- [x] 로컬 operator로 생성·중지·삭제를 직접 실행해 확인
- [x] `uv run pytest`, `uv run pytest -m k8s` 통과(상태 표·실패 신호 표의 행마다 테스트)
- [x] README operator 환경 변수, `backend/CLAUDE.md` 고유 모듈 갱신
- [x] `docs/design-notes.md` 설계 기록·"한눈에 보기", `docs/roadmap.md` 체크
- [x] task.md 체크리스트 모두 완료

## 메모
