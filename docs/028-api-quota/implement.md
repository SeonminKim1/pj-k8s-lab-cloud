# IMPLEMENT: api-quota

## 진행 기록
- ▶ 1단계 (병렬) T1, T2 시작 — T1부터 하나씩. operator가 API용 Quota 읽기 RoleBinding을 만들게 한다
- ✔ T1 완료 — `tenant_manifests.py`(RoleBinding 일곱 번째), `deploy/rbac/api.yaml`(ClusterRole), 테스트 셋(`test_tenant_manifests.py`·`test_tenant_service.py`·`test_deploy_manifests.py`), 009 spec. 단위 테스트 1023개 통과
- ✔ T2 완료 — `k8s_service.py`(`K8sQuotaService`, `QuotaState`), `quota_quantity.py`(새) + 테스트. 단위 테스트 1048개 통과
- ■ 1단계 완료 — 다음: 2단계 T3 (응답 schemas와 QuotaService)
- ✔ T3 완료 — `quota_response.py`, `quota_service.py`(새), `tests/fakes.py`(`FakeQuotaService`), `test_quota_service.py`. 단위 테스트 1066개 통과
- ✔ T4 완료 — `quota_router.py`(새), `dependencies.py`, `main.py`, `error_response.py`(`TENANT_NOT_READY_400`), 테스트 `test_quota_router.py`(새)·`test_dependencies.py`. 단위 테스트 1074개 통과. 로컬 API 직접 호출은 클러스터가 필요해 T5로 옮겼다(유저 요청: k3d는 T5에서)

## spec과 달라진 점
- 없음

## plan과 달라진 점
- `schemas/error_response.py`에 `TENANT_NOT_READY_400`을 더했다. 이 API의 400은 준비 중 하나뿐이라, 공용 `ERROR_400`의 example(이메일 형식)이 `/docs`에 보이면 틀린 안내가 된다(`LOGIN_ERROR_401`과 같은 방식)

## 완료 체크리스트
- [ ] `uv run ruff check .`, `uv run ruff format .` 통과
- [ ] 레이어 규칙·에러 표현 준수
- [ ] spec의 정상·에러 케이스를 로컬 API로 직접 호출해 확인
- [ ] `uv run pytest`, `uv run pytest -m k8s` 통과
- [ ] `/redoc`에서 요청·응답 example이 실제 값으로 보임
- [ ] `docs/getting-started.md` API 표와 `docs/roadmap.md` 갱신
- [ ] task.md 체크리스트 모두 완료

## 메모
- T6: `backend/CLAUDE.md`의 `error_response.py` 항목에 엔드포인트 전용 에러 문서(`TENANT_NOT_READY_400`, `LOGIN_ERROR_401`)를 적는다(T4 리뷰)
