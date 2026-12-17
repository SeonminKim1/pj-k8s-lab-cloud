# IMPLEMENT: component-operator-workspace

## 진행 기록
- ✔ T1 사유 코드·설정·PSA 라벨: `WorkspaceReason`, `WORKSPACE_UNSCHEDULABLE_TIMEOUT_S`, 403 문구 상수를 `k8s_common.py`로, 네임스페이스 PSA `restricted`. 사유 코드 길이를 CRD `maxLength`에서 읽어 비교하는 테스트를 더함(리뷰, `TenantReason` 포함)

## spec과 달라진 점
- 없음

## 완료 체크리스트
- [ ] `uv run ruff check .`, `uv run ruff format .` 통과
- [ ] 레이어 규칙 준수(판단은 `services/`, `operators/`는 반복·기다림·로그만)
- [ ] 로컬 operator로 생성·중지·삭제를 직접 실행해 확인
- [ ] `uv run pytest`, `uv run pytest -m k8s` 통과(상태 표·실패 신호 표의 행마다 테스트)
- [ ] README operator 환경 변수, `backend/CLAUDE.md` 고유 모듈 갱신
- [ ] `docs/design-notes.md` 설계 기록·이력서 요약, `docs/roadmap.md` 체크
- [ ] task.md 체크리스트 모두 완료

## 메모
