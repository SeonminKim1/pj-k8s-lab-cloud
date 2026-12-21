# TASK: api-workspace-sizes

경로는 `backend/` 기준이다. 모델·저장소·에러 항목은 바뀌지 않으므로 스택 기본 순서의 T2(repository)·T3(`ErrorEnum`)은 없다. 응답 schemas는 작아 service와 한 작업으로 묶었다.

## 실행 흐름
1. (순차) T1
2. (순차) T2
3. (순차) T3

## 작업
- [x] T1 [api-workspace-sizes] 응답 schemas(`workspace_size_response.py`, example), service `WorkspaceSizeService`·수량 변환 함수 + service 테스트(실제 프리셋 전부 정수 변환 포함) — 선행: 없음
- [x] T2 [api-workspace-sizes] router `GET /workspace-sizes` 연결(`dependencies.py`, `main.py`), router·OpenAPI 테스트, 로컬 API 직접 호출 — 선행: T1
- [x] T3 [api-workspace-sizes] 문서 갱신(README API 표, `backend/CLAUDE.md`, roadmap, design-notes), `/docs` 확인 — 선행: T2

- 모두 반나절 안이다. 바로 앞 작업의 코드를 import하므로 병렬 묶음은 없다.
- 세 목록의 키 일치 테스트는 이미 있어 새 작업이 없다.
- 이슈 트래커는 `CLAUDE.md`에 설정이 없어 쓰지 않는다.

## 변경: 2026-12-22 코드 리뷰 반영
- [x] T4 [api-workspace-sizes] `/code-review` 지적 세 개 반영(기본 크기 상수, example 비교 테스트, 무한대 거절)과 문서 정리 — 선행: T3
