# IMPLEMENT: api-workspace-sizes

## 진행 기록
- ▶ 1단계 T1 시작 — 응답 schemas와 크기 목록 service(수량 변환 포함)
- ✔ T1 완료 — `schemas/workspace_size_response.py`, `services/workspace_size_service.py`, `tests/test_workspace_size_service.py`. 전체 pytest 통과. 리뷰 반영: 실제 상수 테스트를 example 비교에서 상수 비교로 바꿈(example은 문서용)

- ▶ 2단계 T2 시작 — 라우터 연결(`dependencies.py`, `main.py`)과 router·OpenAPI 테스트
- ✔ T2 완료 — `routers/workspace_size_router.py`, `core/dependencies.py`, `main.py`, `tests/test_workspace_size_router.py`. 전체 pytest 1015개 통과. 로컬 서버 직접 호출은 권한 거절로 하지 못함(아래 메모)

## spec과 달라진 점
- spec 변경 없음. plan에 없던 결정 하나: 라우터는 유저 값을 받지 않고 `dependencies=[Depends(get_current_user)]`로 인증만 건다(서비스가 유저를 쓰지 않는다). 규칙을 `backend/CLAUDE.md` `dependencies.py` 항목에 더했다

## 메모
- T2: 라우터 테스트에서 응답 `default_size`가 `CreateWorkspaceRequest`의 `size` 기본값과 같은지 확인한다(T1 리뷰 제안) → T2에서 `test_default_size_is_create_request_default`로 반영
- 로컬 서버 직접 호출(T2): 권한 요청이 거절돼 아직 하지 않았다. 가입이 개발 DB에 유저를, k3d에 `Tenant`를 만든다
