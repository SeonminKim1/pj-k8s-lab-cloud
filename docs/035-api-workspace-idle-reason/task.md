# TASK: api-workspace-idle-reason

## 실행 흐름
1. (순차) T1
2. (순차) T2
3. (순차) T3
4. (순차) T4

- 새 `ErrorEnum`·저장소·서비스 변경이 없어 스택 기본 순서의 T2·T3·T4는 없다. 응답 모델·계약(T1) → 라우터 응답(T2) → 클러스터(T3) → 문서(T4)다.
- 작업마다 끝나면 `uv run ruff check .`·`uv run ruff format .`·`uv run pytest`가 통과해야 한다. 계약을 바꾸는 T1부터 콘솔 `npm test`도 통과해야 한다.
- 위험한 작업(독립 리뷰)은 없다(응답 필드 하나, 읽기만 한다).

## 작업
- [x] T1 [api-workspace-idle-reason] schemas: `StopReasonValue`, `response_stop_reason`, `WorkspaceResponse.stop_reason`(`from_workspace`에서 채움), 응답·목록 예시(목록에 `idle` 항목 하나). 단위 테스트 `test_workspace_schemas.py`: 값 계산 표 행마다(정리 중 → null 포함), 숫자 아닌 annotation(CR dict로), 상태와 상관없음(멈추는 중·`failed`), 예시 검증. 예시가 늘어 깨지는 기존 테스트는 가정을 고친다. T1 안에서 `openapi.json`·콘솔 예시(중지 예시는 `user`)도 다시 맞춘다(스냅샷 테스트가 T1에서 바로 깨지므로) — 선행: 없음
- [ ] T2 [api-workspace-idle-reason] 라우터 응답: `test_workspace_router.py`에 목록·상세·생성·중지·시작의 `stop_reason`, 이미 유휴로 멈춘 것의 중지 → `idle`, 유휴로 멈춘 것의 시작 → null — 선행: T1
- [ ] T3 [api-workspace-idle-reason] 클러스터: `tests/k8s/test_workspace_idle.py`의 유휴 시나리오에 목록 API 조회(API 서비스 계정)를 더해 유휴 중지 → `idle`, 다시 시작 → null, 유저 중지(서비스 `stop_workspace`, 응답 `user`) → `user`. `uv run pytest -m k8s tests/k8s/test_workspace_idle.py` — 선행: T1
- [ ] T4 [api-workspace-idle-reason] 문서: `docs/getting-started.md` API 표, `backend/CLAUDE.md`(`workspace_response.py`·`workspace_models.py` 줄), `docs/roadmap.md`(항목·Tier 2 요약·"다음" 줄), 필요하면 `docs/design-notes.md` 한 줄. `/redoc`에서 목록 예시에 `stop_reason`이 보이는지 — 선행: T2, T3
