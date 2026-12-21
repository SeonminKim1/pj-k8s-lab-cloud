# IMPLEMENT: api-workspace-sizes

## 진행 기록
- ▶ 1단계 T1 시작 — 응답 schemas와 크기 목록 service(수량 변환 포함)
- ✔ T1 완료 — `schemas/workspace_size_response.py`, `services/workspace_size_service.py`, `tests/test_workspace_size_service.py`. 전체 pytest 통과. 리뷰 반영: 실제 상수 테스트를 example 비교에서 상수 비교로 바꿈(example은 문서용)

## spec과 달라진 점
- 없음

## 메모
- T2: 라우터 테스트에서 응답 `default_size`가 `CreateWorkspaceRequest`의 `size` 기본값과 같은지 확인한다(T1 리뷰 제안)
