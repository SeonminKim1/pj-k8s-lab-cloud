# IMPLEMENT: api-quota

## 진행 기록
- ▶ 1단계 (병렬) T1, T2 시작 — T1부터 하나씩. operator가 API용 Quota 읽기 RoleBinding을 만들게 한다
- ✔ T1 완료 — `tenant_manifests.py`(RoleBinding 일곱 번째), `deploy/rbac/api.yaml`(ClusterRole), 테스트 셋(`test_tenant_manifests.py`·`test_tenant_service.py`·`test_deploy_manifests.py`), 009 spec. 단위 테스트 1023개 통과
- ✔ T2 완료 — `k8s_service.py`(`K8sQuotaService`, `QuotaState`), `quota_quantity.py`(새) + 테스트. 단위 테스트 1048개 통과
- ■ 1단계 완료 — 다음: 2단계 T3 (응답 schemas와 QuotaService)
- ✔ T3 완료 — `quota_response.py`, `quota_service.py`(새), `tests/fakes.py`(`FakeQuotaService`), `test_quota_service.py`. 단위 테스트 1066개 통과
- ✔ T4 완료 — `quota_router.py`(새), `dependencies.py`, `main.py`, `error_response.py`(`TENANT_NOT_READY_400`), 테스트 `test_quota_router.py`(새)·`test_dependencies.py`. 단위 테스트 1074개 통과. 로컬 API 직접 호출은 클러스터가 필요해 T5로 옮겼다(유저 요청: k3d는 T5에서)
- ▶ 4단계 T5 시작 — `deploy/k3d/install.sh`로 새 ClusterRole 설치, 클러스터 테스트 작성
- ✔ T5 완료 — `test_rbac.py`(Quota `get`만, RoleBinding 있는 네임스페이스만), `test_operator_tenant.py`(새 RoleBinding, `Ready`), `test_quota_api.py`(새, 한도 환경 변수 `1500m`·`3Gi` 반영, Running 뒤 사용량 = Quota `status`). 전체 `pytest -m k8s` 99 passed, 1 error(아래 메모). 로컬 API 직접 호출: 가입 → 200(0/10, 0/2000, 0/4Gi), small Running 뒤 200(1/10, 500/2000, 1Gi/4Gi), 토큰 없음 401. 기존 유저 네임스페이스 23곳 모두 새 RoleBinding이 생겼고 API 계정은 `get`만 된다(`kubectl auth can-i`)

- ✔ T6 완료 — `docs/getting-started.md` API 표, `backend/CLAUDE.md` 고유 모듈, `docs/roadmap.md`(api-quota 완료, ui-quota 남음), `docs/design-notes.md` 30장과 한눈에 보기 한 줄. OpenAPI 응답 키 200·400·401·500, 400 example은 `tenant_not_ready`
- ■ 모든 작업 완료 — 다음: `/code-review`
- ✔ T7 완료 — `/code-review` 지적 5건 반영. `Ready` 뒤 403을 500에서 400 준비 중 + 경고 로그로 바꿈(유저 결정, SPEC 수정). 수량 Overflow·2^53 - 1 초과를 None으로. 권한 테스트가 `resourceNames` 규칙을 세지 않게. operator.yaml 주석. 단위 테스트 1080개 통과

## spec과 달라진 점
- 코드 리뷰 뒤 `Ready` 뒤 Quota 조회 403을 500에서 `TENANT_NOT_READY`(400)와 경고 로그로 바꿨다. 정상 흐름에서도 세 경우(네임스페이스 삭제 뒤 낡은 `Ready`, RBAC 캐시 지연, 배포 직후 기존 유저)에 생기기 때문이다. `spec.md` 에러 케이스와 `docs/design-notes.md` 30.2를 함께 고쳤다
- 수량 상한(2^53 - 1)을 더했다. 넘으면 해석할 수 없는 값으로 본다(`spec.md` "값 바꾸기")

## plan과 달라진 점
- `schemas/error_response.py`에 `TENANT_NOT_READY_400`을 더했다. 이 API의 400은 준비 중 하나뿐이라, 공용 `ERROR_400`의 example(이메일 형식)이 `/docs`에 보이면 틀린 안내가 된다(`LOGIN_ERROR_401`과 같은 방식)

## 완료 체크리스트
- [x] `uv run ruff check .`, `uv run ruff format .` 통과
- [x] 레이어 규칙·에러 표현 준수
- [x] spec의 정상·에러 케이스를 로컬 API로 직접 호출해 확인
- [x] `uv run pytest` 통과, `uv run pytest -m k8s` 99 통과·1 에러(메모의 teardown 경합. 무관으로 판단: 모듈 단독 2회 통과, main 재현은 안 함)
- [x] OpenAPI example: 테스트로 200 example과 400 example의 code를 확인했다. `/redoc` 화면은 직접 열어 보지 않았다(로컬 `/docs` 응답 200만 확인)
- [x] `docs/getting-started.md` API 표와 `docs/roadmap.md` 갱신
- [x] task.md 체크리스트 모두 완료

## 메모
- T5: 로컬 k3d 노드(8Gi)에 예전 화면 확인용 workspace 7개가 Running이라 메모리 요청이 92%였고, 테스트 workspace가 Pending에서 멈췄다. 유저 확인 후 7개를 `desiredState=Stopped`로 바꿨다(PVC는 남음)
- T5: `test_quota_api.py`를 `test_operator_tenant.py`보다 먼저 돌리면 `test_namespace_deleted_recovers`가 실패했다. 쿼터 테스트가 workspace 삭제를 기다리지 않고 끝나, 지워지는 네임스페이스가 다음 모듈과 겹쳤다. 삭제가 끝날 때까지 기다리게 고친 뒤 두 순서 모두 통과
- T5: 전체 `pytest -m k8s`에서 `test_workspace_api.py::test_stop_and_start` teardown이 한 번 에러였다. operator 로그에 "지워지는 네임스페이스에 Ingress apply 403"이 남아 conftest의 권한 거절 검사가 걸렸다(앞 테스트의 `leaving` workspace를 Tenant 삭제 중에 반영). 이 기능이 바꾼 코드(Tenant RoleBinding, 쿼터 읽기)와 닿지 않고, 모듈 단독으로는 두 번 모두 통과했다. main에서 같은 실행으로 재현해 보지는 않았다
- T5: 전체 클러스터 테스트를 실수로 두 번 겹쳐 돌려 operator가 둘이 됐다. 그 두 결과는 버리고 단독으로 다시 돌린 결과만 적었다
- 로컬 개발 DB에 확인용 계정(`quota-check-*@example.com`)과 그 Tenant가 남아 있다(workspace는 지움)
- T6: `backend/CLAUDE.md`의 `error_response.py` 항목에 엔드포인트 전용 에러 문서(`TENANT_NOT_READY_400`, `LOGIN_ERROR_401`)를 적는다(T4 리뷰)
