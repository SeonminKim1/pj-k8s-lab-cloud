# IMPLEMENT: api-workspace-lifecycle

## 진행 기록
- ✔ T1 service: `WorkspaceService.stop_workspace`·`start_workspace`와 공통 `_set_desired_state`(조회 → 같은 값이면 쓰지 않음 → `set_desired_state` → 사라짐·정리 중이면 404). 가짜 저장소에 `set_desired_state`(값이 바뀔 때만 `generation` 증가)와 경합 흉내용 `next_set_result`. service 테스트 추가(중지·시작 관련 24개), 전체 716개 통과. 리뷰 반영: 정상 케이스의 기대 status를 enum 값 변환 대신 리터럴로
- ✔ T2 router: `POST /{name}/stop`·`/start`(200 `WorkspaceResponse`, 404만 엔드포인트에, 에러 문서 경로는 012 spec). router 테스트 8개(200·멱등 generation, 404 다섯 가지 같은 본문, 401, 본문·쿼리 무시, OpenAPI), 전체 724개 통과. 리뷰 반영: `backend/CLAUDE.md` `error_response.py` 항목의 404 대상에 중지·시작 추가, 에러 문서 상수를 기존 상수 옆으로

## spec과 달라진 점
- 없음

## 완료 체크리스트
- [ ] `uv run ruff check .`, `uv run ruff format .` 통과
- [ ] 레이어 규칙·에러 표현 준수
- [ ] `/docs`에서 중지·시작을 직접 호출해 확인
- [ ] `uv run pytest`, `uv run pytest -m k8s` 통과
- [ ] `/redoc`에서 두 경로의 응답 example 확인
- [ ] README API 표, `backend/CLAUDE.md`, `docs/roadmap.md`, `docs/design-notes.md` 갱신
- [ ] task.md 체크리스트 모두 완료

## 메모
