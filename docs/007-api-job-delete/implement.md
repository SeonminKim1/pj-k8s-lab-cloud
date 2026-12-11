# IMPLEMENT: api-job-delete

## 진행 기록
- ▶ 1단계 (순차) T1 시작 — `delete_job`이 `owner: User`를 받게 한다. 라우터가 `CurrentUser`를 읽지 않고 그대로 넘기기 위해서다.
- ✔ T1 완료 — `services/job_service.py`, `tests/test_job_service.py`(호출 9곳), `tests/integration/test_job_service.py`. ruff 통과, 단위 326개·통합 26개 통과.

## spec과 달라진 점
- 없음

## 완료 체크리스트
- [ ] `uv run ruff check .`, `uv run ruff format .` 통과
- [ ] 레이어 규칙·에러 표현 준수
- [ ] spec의 정상 케이스와 에러 케이스를 `/docs`에서 직접 호출해 확인
- [ ] `uv run pytest`, `uv run pytest -m integration` 통과
- [ ] `/redoc`에서 요청·응답 example 확인
- [ ] README API 표, `backend/CLAUDE.md` 고유 모듈 갱신
- [ ] task.md 체크리스트 모두 완료

## 메모
- plan·task와 다른 구현: 통합 테스트(`tests/integration/test_job_service.py`)에 `_user` 헬퍼 대신 모듈 상수 `_ALICE`를 뒀다. 유저가 필요한 곳이 동시 삭제 테스트 한 곳뿐이다.
