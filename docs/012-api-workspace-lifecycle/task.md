# TASK: api-workspace-lifecycle

경로는 `backend/` 기준이다. 모델·저장소·에러 항목은 바뀌지 않으므로 스택 기본 순서의 T1~T3은 없다.

## 실행 흐름
1. (순차) T1
2. (순차) T2
3. (순차) T3
4. (순차) T4

## 작업
- [ ] T1 [api-workspace-lifecycle] service 중지·시작 로직 + 가짜 저장소 `set_desired_state` + service 테스트 — 선행: 없음
- [ ] T2 [api-workspace-lifecycle] router `POST /{name}/stop`·`/start` 연결, router·OpenAPI 테스트 — 선행: T1
- [ ] T3 [api-workspace-lifecycle] 클러스터 테스트(생성 → 중지 → 시작, 파일·PVC 유지, 반복 시 generation 그대로) — 선행: T2
- [ ] T4 [api-workspace-lifecycle] 문서 갱신(README API 표, `backend/CLAUDE.md`, roadmap, design-notes), `/redoc` 확인 — 선행: T3

- T3은 T1의 서비스만 쓰지만, 라우터까지 붙은 뒤 한 번에 실측하려고 T2 뒤에 둔다.
- 이슈 트래커는 `CLAUDE.md`에 설정이 없어 쓰지 않는다.
