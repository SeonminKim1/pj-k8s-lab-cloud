# TASK: domain-workspace-crd

코드 경로는 `backend/`, 클러스터 설정은 루트 `deploy/` 기준이다. 테스트 케이스는 `plan.md` "테스트" 표를 따른다. 병렬 단계도 작업 확인을 받으며 하나씩 진행하고, 작업마다 독립 리뷰를 거친 뒤 작업 확인을 받는다.

- **확인 명령**: 커밋 전에 기본 `uv run pytest`(클러스터·DB 없음), ruff check·format을 통과해야 한다. `tests/k8s/`를 더하거나 고친 작업은 `uv run pytest -m k8s`도 통과해야 한다. 렌더러를 바꾸는 T4는 job 통합 테스트(`uv run pytest -m integration`)도 돌린다.
- 마커 `k8s`와 `addopts` 변경은 첫 `tests/k8s/` 파일과 같은 커밋(T3)에 넣는다. 그래야 기본 실행에 클러스터 테스트가 섞이는 커밋이 없다.
- 클러스터 테스트는 로컬 k3d 클러스터 `k8s-lab`(컨텍스트 `k3d-k8s-lab`)에서 돈다.
- 이슈 트래커는 설정되지 않아(`CLAUDE.md` 블록 주석 처리) 이슈를 만들지 않는다.

## 실행 흐름
1. (순차) T1
2. (병렬) T2, T4, T5
3. (순차) T3
4. (순차) T6
5. (순차) T7

## 작업
- [x] T1 [domain-workspace-crd] CR 모델과 이름 규칙 — 선행: 없음
  - `models/workspace_models.py`: 그룹·버전·kind·복수형 상수, enum 4개, `SizePreset`·`SIZE_PRESETS`(옮김), `WorkspaceSpec`, `WorkspaceStatus`, `Workspace`(`from_k8s`, `to_k8s`, `owner_id`)
  - `models/tenant_models.py`: `TenantPhase`, `TenantStatus`, `Tenant.from_k8s`
  - `models/k8s_names.py`: 공개 패턴 상수, workspace 이름 함수·타입. job 이름 함수는 이것을 부른다
  - `models/job_models.py`: 실제로 쓰는 것만 `workspace_models`에서 가져온다. `JobSize`는 그대로 둔다
  - `services/job_templates.py`: 프리셋 import를 `workspace_models`로 바꾼다(한 줄, 파일은 T4에서 지운다)
  - 테스트: `tests/test_workspace_models.py`, `tests/test_tenant_models.py`, `tests/test_job_models.py`(`JobSize` 값 일치 추가), 기존 `tests/test_k8s_names.py`가 통과
- [x] T2 [domain-workspace-crd] CRD 정의 — 선행: T1
  - `deploy/crds/workspaces.yaml`, `deploy/crds/tenants.yaml`
  - `uv add --dev pyyaml`
  - 테스트: `tests/test_crd_schema.py`(클러스터 없이 YAML과 코드의 값 비교)
  - 직접 확인: `kubectl apply --dry-run=server -f deploy/crds/`
- [x] T3 [domain-workspace-crd] 권한·설치 스크립트와 클러스터 테스트 기반 — 선행: T2
  - `deploy/rbac/api.yaml`, `deploy/k3d/install.sh`
  - `pyproject.toml`에 마커 `k8s`와 `addopts` 변경
  - `tests/k8s/conftest.py`: 컨텍스트 확인, 테스트 네임스페이스, 가장 클라이언트
  - 테스트: `tests/k8s/test_install.py`, `tests/k8s/test_crd_validation.py`, `tests/k8s/test_rbac.py`
  - 직접 확인: `deploy/k3d/install.sh` 두 번 실행, `kubectl get k8slab -A`
- [x] T4 [domain-workspace-crd] 렌더러 입력을 Workspace로 — 선행: T1
  - `services/workspace_templates.py`(새 파일, `job_templates.py`에서 옮겨 고침), `services/job_templates.py` 삭제
  - `services/job_service.py`: `render_job_manifests`
  - 테스트: `tests/test_workspace_templates.py` 추가, `tests/test_job_templates.py` 삭제, `tests/test_job_service.py`·`tests/test_job_schemas.py`·`tests/integration/test_job_repository.py` 수정
- [x] T5 [domain-workspace-crd] 쿠버네티스 클라이언트와 CR 저장소 — 선행: T1
  - `core/k8s.py`: `load_k8s_request_timeout`, `build_k8s_api_client`
  - `repository/k8s_common.py`, `repository/workspace_repository.py`(내부 예외 5개), `repository/tenant_repository.py`
  - 테스트: `tests/test_k8s.py`, `tests/test_workspace_repository.py`, `tests/test_tenant_repository.py`(가짜 `CustomObjectsApi`)
- [x] T6 [domain-workspace-crd] 저장소 클러스터 테스트(Quota 동시 생성 포함) — 선행: T3, T5
  - 테스트: `tests/k8s/test_workspace_repository.py`, `tests/k8s/test_tenant_repository.py`
  - 결과로 SPEC의 실측 값(동시 생성 결과, 403 메시지)을 다시 확인하고, 달라지면 `spec.md`와 `implement.md`에 남긴다
- [x] T7 [domain-workspace-crd] 문서 갱신 — 선행: T6
  - 루트 `CLAUDE.md` "저장소 구성"에 `deploy/` 행
  - `backend/CLAUDE.md`: 고유 모듈, 레이어 규칙의 예외(CR 저장소), 테스트 예외(`k8s` 마커)
  - 루트 `README.md`: k3d 설치, `K8S_REQUEST_TIMEOUT_S`, `uv run pytest -m k8s`
  - `docs/design-notes.md`: 설계 고민(Quota 준비 지연, 403 메시지 구분, CR 저장소 위치, 값 목록 일치)과 "한눈에 보기"
  - 완료 체크리스트
