# TASK: api-workspace-access

## 실행 흐름
1. (병렬) T1, T2
2. (순차) T3
3. (순차) T4

- 새 `ErrorEnum`이 없어 에러 항목 작업은 없다.
- 병렬 단계도 작업 확인은 하나씩 받는다(T1 → T2).

## 작업
- [x] T1 [api-workspace-access] schemas: `WorkspaceResponse`에 `url`, `WorkspaceDetailResponse`(`token`), `token` repr 제외, example 상수 + `test_workspace_schemas.py` — 선행: 없음
- [x] T2 [api-workspace-access] services: `k8s_service.py`에서 `call_converted` 추출, `K8sSecretService` 분리, `K8sService`가 주입받아 넘겨줌. `dependencies.py`의 `build_k8s_secret_service`·`build_k8s_service` 조립 + `test_k8s_service.py`(기존 토큰·에러 테스트 이전)·`test_dependencies.py`. operator 단위 테스트 전체 통과 — 선행: 없음
- [x] T3 [api-workspace-access] services: `WorkspaceService`가 `K8sSecretService`를 받고 상세가 토큰을 읽어 `WorkspaceDetailResponse`를 돌려줌. `FakeSecretService` + `test_workspace_service.py`(기존 테스트의 생성자 인자 포함) — 선행: T1, T2
- [x] T4 [api-workspace-access] router 연결: 상세 반환 타입·example·`Cache-Control: no-store`·description, `get_k8s_secret_service`·`get_workspace_service` 연결 + `test_workspace_router.py`·`test_openapi.py`. 클러스터 테스트(API 서비스 계정으로 상세 → JupyterLab 접속, 기존 notebook 테스트 회귀). 문서 갱신(`backend/CLAUDE.md`, 010 spec 응답 표·넘김 규칙, 013 spec 넘김 규칙, README) — 선행: T3
