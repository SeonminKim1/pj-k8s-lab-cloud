# IMPLEMENT: api-workspace-idle-reason

기능을 진행할 때 이 문서를 빠뜨려, Tier 2 문서 정리(2026-12-24)에서 커밋과 PR #53 본문을 보고 채웠다.

## 진행 기록
| 작업 | 커밋 | 결과 |
|---|---|---|
| T1 응답 모델·계약 | `ef209e3` | `StopReasonValue`, `response_stop_reason`, `WorkspaceResponse.stop_reason`. `openapi.json`과 콘솔 예시(중지 예시는 `user`)를 함께 맞춤 |
| T2 라우터 응답 | `ee3df8b` | 목록·상세·생성·중지·시작의 `stop_reason`, 이미 유휴로 멈춘 것의 중지 → `idle`, 유휴로 멈춘 것의 삭제 → null |
| T3 클러스터 | `27c6ff4` | 유휴 중지(20초) 뒤 API 서비스 계정 권한의 목록이 `idle`, 시작 뒤 null, 유저 중지 뒤 `user` |
| T4 문서 | `d361412` | `backend/CLAUDE.md`, `getting-started.md` API 표, `design-notes.md` 35.5, 로드맵 |

## spec과 달라진 점
- 없음

## 완료 체크리스트
- [x] `uv run ruff check .`·`uv run ruff format .` 통과
- [x] `uv run pytest` 1226 passed, 콘솔 `npm test` 1240 passed
- [x] `uv run pytest -m k8s tests/k8s/test_workspace_idle.py` 3 passed
- [x] 이번 변경으로 틀려진 문서를 고침
- [x] task.md 체크리스트 모두 완료

## 메모
- 독립 리뷰(TASK 뒤 한 번)에서 정리 중에 generation이 올라 `idle`이 `user`로 바뀌는 문제를 찾아 SPEC에 반영했다(k3d 실측 1 → 2).
- `/code-review` nit 1건을 반영했다(`046b485`, 중지 응답 `/docs` 예시를 `stopped`·`user`로).
