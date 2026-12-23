# TASK: api-quota

경로는 `backend/` 기준이다. DB·`ErrorEnum` 변경이 없어 스택 기본 순서의 T2(repository)·T3(에러 항목)는 없다. 대신 operator의 RoleBinding과 쿠버네티스 읽기 래퍼가 있다.

## 실행 흐름
1. (병렬) T1, T2
2. (순차) T3
3. (순차) T4
4. (순차) T5
5. (순차) T6

## 작업
- [x] T1 [api-quota] operator: `tenant_manifests.py`에 RoleBinding `k8slab-api-quota-reader`, `deploy/rbac/api.yaml`에 ClusterRole. 테스트 `test_tenant_manifests.py`·`test_tenant_service.py`·`test_deploy_manifests.py`(동사 포함 관계), `docs/009-component-operator-tenant/spec.md` 리소스 표 — 선행: 없음
- [x] T2 [api-quota] 읽기 래퍼 `K8sQuotaService`(`k8s_service.py`)와 수량 변환 `quota_quantity.py` + 테스트(`test_k8s_service.py`, `test_quota_quantity.py`) — 선행: 없음
- [x] T3 [api-quota] 응답 schemas(`quota_response.py`, example)와 `QuotaService` + service 테스트(SPEC 에러 케이스 전부) — 선행: T2
- [x] T4 [api-quota] router `GET /quota` 연결(`dependencies.py`, `main.py`), router·OpenAPI 테스트, 조립 테스트(`test_dependencies.py`), 로컬 API 직접 호출(operator로 `Tenant`를 `Ready`로 만든 뒤. 로컬 API는 관리자 kubeconfig라 권한은 T5에서 본다) — 선행: T3
- [x] T5 [api-quota] 클러스터 테스트: `test_rbac.py`(허용·거절), `test_operator_tenant.py`(새 RoleBinding, `Ready`), `test_quota_api.py`(응답 = Quota `status`, 한도 환경 변수 반영) — 선행: T1, T4
- [x] T6 [api-quota] 문서: `docs/getting-started.md` API 표, `backend/CLAUDE.md` 고유 모듈, `docs/roadmap.md`, `docs/design-notes.md`(맨 위 "한눈에 보기" 포함), `/docs`·`/redoc` 확인(`/redoc` 화면은 보지 않음, implement.md) — 선행: T5

- 모두 반나절 안이다.
- T1과 T2는 서로 import하지 않아 병렬이지만, 작업 확인을 하나씩 받으므로 T1부터 한다.
- T5를 따로 둔 이유: k3d 클러스터와 operator를 띄워야 해서 단위 테스트와 실행 조건이 다르다.
- 이슈 트래커는 `CLAUDE.md`에 설정이 없어 쓰지 않는다.

## 변경: 2026-12-24 코드 리뷰 반영
- [x] T7 [api-quota] `/code-review` 지적 다섯 반영(`Ready` 뒤 403 → 준비 중, RBAC 캐시 지연, 수량 오버플로, 권한 테스트의 `resourceNames`, operator.yaml 주석)과 문서 — 선행: T6
