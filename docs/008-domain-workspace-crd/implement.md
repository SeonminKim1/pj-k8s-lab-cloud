# IMPLEMENT: domain-workspace-crd

## 진행 기록
- ▶ 1단계 (순차) T1 시작 — 뒤 작업이 모두 쓰는 CR 모델과 값 목록의 유일한 정의
- ✔ T1 완료 — `workspace_models.py`·`tenant_models.py` 추가, 크기 프리셋 이동, `k8s_names.py`에 workspace 이름 규칙과 공개 패턴 상수. `uv run pytest` 366 통과
- ▶ 2단계 (병렬) T2, T4, T5 시작 — 하나씩 진행. CRD 정의 → 렌더러 → 저장소
- ✔ T2 완료 — `deploy/crds/` CRD 두 개(서버 dry-run 통과), `pyyaml` 개발 의존성, `tests/test_crd_schema.py`(enum·이름 CEL·필수·변경 금지·서브리소스 비교). `uv run pytest` 372 통과. 출력 열·약칭 같은 표시용 값은 코드와 연결되지 않아 T3의 `kubectl get`으로 확인한다
- ✔ T4 완료 — `job_templates.py` → `workspace_templates.py`(입력 `Workspace`, 라벨·selector `k8slab.io/workspace`, ownerReferences, replicas = desiredState), 타입별 렌더러 표, job 어댑터 `render_job_manifests`. `uv run pytest` 375, `-m integration` 29 통과. 바뀐 네 항목 외의 매니페스트 내용은 옛 렌더러와 같다(리뷰어 비교)
- ✔ T5 완료 — `core/k8s.py`(클라이언트, `K8S_REQUEST_TIMEOUT_S`), `repository/k8s_common.py`·`workspace_repository.py`(내부 예외 5개)·`tenant_repository.py`, 가짜 `CustomObjectsApi` 단위 테스트. `uv run pytest` 404 통과, 로컬 k3d에 읽기 전용 호출로 접속 확인
- ■ 2단계 완료 — 다음: 3단계 T3 (권한·설치 스크립트·클러스터 테스트 기반)
- ▶ 3단계 (순차) T3 시작 — 로컬 k3d에 CRD·권한 실제 설치
- ✔ T3 완료 — `deploy/rbac/api.yaml`, `deploy/k3d/install.sh`(첫 실행 5분 2초, 두 번째 5.5초), 마커 `k8s`, `tests/k8s/`(설치 두 번, CRD 검증, 권한 허용·거절). `uv run pytest` 404, `-m k8s` 28 통과. 테스트 네임스페이스는 1분 안에 모두 지워짐. 첫 실행 직후 `kubectl get k8slab`이 discovery 캐시 때문에 실패했다가 캐시 갱신 뒤 동작
- ■ 3단계 완료 — 다음: 4단계 T6 (저장소 클러스터 테스트)
- ▶ 4단계 (순차) T6 시작 — 저장소를 실제 클러스터에 붙여 SPEC의 실측 값을 다시 확인
- ✔ T6 완료 — `tests/k8s/test_workspace_repository.py`(왕복, 같은 이름 동시 생성 1개 성공, 없는 네임스페이스, 정리 중 CR, Quota 3에 동시 8개 → 3개 성공·5개 `WorkspaceQuotaExceeded`), `test_tenant_repository.py`(`ensure` 동시 5번). `-m k8s` 36 통과. 동시 호출 8개가 2ms 안에 시작해 서로 겹치는 것을 따로 확인. SPEC 실측 값과 달라진 것 없음
- ■ 4단계 완료 — 다음: 5단계 T7 (문서 갱신)
- ✔ T7 완료 — 루트 `CLAUDE.md`(`deploy/` 행), `backend/CLAUDE.md`(클러스터 테스트, CR 저장소 예외, 고유 모듈), README(k3d 설치, `K8S_REQUEST_TIMEOUT_S`, `-m k8s`), `docs/design-notes.md` 6장(6.1~6.5)과 "한눈에 보기" 2줄

## spec과 달라진 점
- `Workspace.owner_id`는 변환할 때가 아니라 읽을 때 `ValueError`를 낸다(`spec.md` 수정).
- `load_k8s_request_timeout`은 PLAN의 `ValueError` 대신 `RuntimeError`를 낸다. `auth_settings`처럼 잘못된 설정이면 기동을 실패시키는 기존 방식에 맞췄다.
- 설치 스크립트의 Quota 대기는 PLAN의 최대 100번(5분) 대신 200번(10분)이다. 실제 첫 설치에서 대기가 약 4분 50초 걸려 5분에 거의 닿았다(`spec.md` 수정).
- CRD 변경 금지 클러스터 테스트는 `size`만 본다. `type`은 값이 하나뿐이라 바꿔 볼 수 없고, 같은 규칙이 붙은 것은 `tests/test_crd_schema.py`가 확인한다.

## 완료 체크리스트
- [x] `uv run ruff check .`, `uv run ruff format .` 통과
- [x] 레이어 규칙(CR 저장소 예외는 `backend/CLAUDE.md`에 기록)·내부 예외 표현 준수
- [x] 설치 스크립트 실행(첫 실행 5분 2초, 이후 5.5초)과 `kubectl get k8slab -A`로 직접 확인(출력 열 TYPE·SIZE·DESIRED·PHASE·AGE)
- [x] `uv run pytest` 404, `uv run pytest -m integration` 29, `uv run pytest -m k8s` 36 통과
- [x] README·`CLAUDE.md`·`backend/CLAUDE.md`·`docs/design-notes.md` 갱신
- [x] task.md 체크리스트 모두 완료
- 해당 없음: `/redoc` example 확인(이 기능에는 API가 없다)

## 메모
- 테스트하지 않은 것: `status unknown for quota` 문구(재현 비결정적, SPEC 단계 수동 실측), 동시 `set_desired_state`(merge patch라 마지막 값이 남는 것이 당연함), 삭제 직후 Quota 사용량 지연(`api-workspace`에서 허용 여부와 함께 확인).
