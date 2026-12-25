# IMPLEMENT: api-workspace-sizes

## 진행 기록
- ▶ 1단계 T1 시작 — 응답 schemas와 크기 목록 service(수량 변환 포함)
- ✔ T1 완료 — `schemas/workspace_size_response.py`, `services/workspace_size_service.py`, `tests/test_workspace_size_service.py`. 전체 pytest 통과. 리뷰 반영: 실제 상수 테스트를 example 비교에서 상수 비교로 바꿈(example은 문서용)

- ▶ 2단계 T2 시작 — 라우터 연결(`dependencies.py`, `main.py`)과 router·OpenAPI 테스트
- ✔ T2 완료 — `routers/workspace_size_router.py`, `core/dependencies.py`, `main.py`, `tests/test_workspace_size_router.py`. 전체 pytest 1015개 통과. 로컬 서버 직접 호출은 권한 거절로 하지 못함(아래 메모)
- ▶ 3단계 T3 시작 — 문서 갱신
- ✔ T3 완료 — README API 표, `backend/CLAUDE.md` 고유 모듈, roadmap, design-notes 22장과 "한눈에 보기" 한 줄. `/docs`·`/redoc`은 아래 로컬 확인에서 열었다
- ✔ 로컬 직접 호출(2026-12-22, uvicorn + 개발 PostgreSQL + k3d) — 가입 201, 토큰 있음 200(세 크기·`default_size: small`, SPEC 예와 같은 값), 토큰 없음 401 `auth_invalid_token`, `/workspaces/sizes` 404 `workspace_not_found`(이름 자리 그대로), `/docs`·`/redoc` 200, OpenAPI 응답 코드 200·401·500과 example
- ■ 모든 작업 완료 — 다음: 완료 체크리스트, `/code-review`

## 변경: 2026-12-22 코드 리뷰 반영
- `/code-review` 결과 버그 없음, nit 세 개를 모두 반영했다(`plan.md` 변경 섹션). 전체 pytest 1017개 통과

## spec과 달라진 점
- spec 변경 없음. plan에 없던 결정 하나: 라우터는 유저 값을 받지 않고 `dependencies=[Depends(get_current_user)]`로 인증만 건다(서비스가 유저를 쓰지 않는다). 규칙을 `backend/CLAUDE.md` `dependencies.py` 항목에 더했다

## 메모
- T2: 라우터 테스트에서 응답 `default_size`가 `CreateWorkspaceRequest`의 `size` 기본값과 같은지 확인한다(T1 리뷰 제안) → T2에서 `test_default_size_is_create_request_default`로 반영
- 로컬 서버 직접 호출(T2): 처음 두 번은 권한이 거절됐고, 2026-12-22에 다시 요청해 했다(진행 기록). 확인용 유저 `sizes-check-*@example.com` 하나와 그 `Tenant`가 개발 DB·k3d에 남았다
