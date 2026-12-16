# IMPLEMENT: domain-workspace-crd

## 진행 기록
- ▶ 1단계 (순차) T1 시작 — 뒤 작업이 모두 쓰는 CR 모델과 값 목록의 유일한 정의
- ✔ T1 완료 — `workspace_models.py`·`tenant_models.py` 추가, 크기 프리셋 이동, `k8s_names.py`에 workspace 이름 규칙과 공개 패턴 상수. `uv run pytest` 366 통과
- ▶ 2단계 (병렬) T2, T4, T5 시작 — 하나씩 진행. CRD 정의 → 렌더러 → 저장소
- ✔ T2 완료 — `deploy/crds/` CRD 두 개(서버 dry-run 통과), `pyyaml` 개발 의존성, `tests/test_crd_schema.py`(enum·이름 CEL·필수·변경 금지·서브리소스 비교). `uv run pytest` 372 통과. 출력 열·약칭 같은 표시용 값은 코드와 연결되지 않아 T3의 `kubectl get`으로 확인한다
- ✔ T4 완료 — `job_templates.py` → `workspace_templates.py`(입력 `Workspace`, 라벨·selector `k8slab.io/workspace`, ownerReferences, replicas = desiredState), 타입별 렌더러 표, job 어댑터 `render_job_manifests`. `uv run pytest` 375, `-m integration` 29 통과. 바뀐 네 항목 외의 매니페스트 내용은 옛 렌더러와 같다(리뷰어 비교)
- ✔ T5 완료 — `core/k8s.py`(클라이언트, `K8S_REQUEST_TIMEOUT_S`), `repository/k8s_common.py`·`workspace_repository.py`(내부 예외 5개)·`tenant_repository.py`, 가짜 `CustomObjectsApi` 단위 테스트. `uv run pytest` 404 통과, 로컬 k3d에 읽기 전용 호출로 접속 확인

## spec과 달라진 점
- `Workspace.owner_id`는 변환할 때가 아니라 읽을 때 `ValueError`를 낸다(`spec.md` 수정).
- `load_k8s_request_timeout`은 PLAN의 `ValueError` 대신 `RuntimeError`를 낸다. `auth_settings`처럼 잘못된 설정이면 기동을 실패시키는 기존 방식에 맞췄다.

## 완료 체크리스트
- [ ] `uv run ruff check .`, `uv run ruff format .` 통과
- [ ] 레이어 규칙(CR 저장소 예외 포함)·내부 예외 표현 준수
- [ ] 설치 스크립트 실행과 `kubectl get k8slab -A`로 직접 확인
- [ ] `uv run pytest`, `uv run pytest -m k8s`, `uv run pytest -m integration` 통과
- [ ] README·`CLAUDE.md`·`backend/CLAUDE.md`·`docs/design-notes.md` 갱신
- [ ] task.md 체크리스트 모두 완료

## 메모
