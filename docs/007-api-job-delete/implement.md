# IMPLEMENT: api-job-delete

## 진행 기록
- ▶ 1단계 (순차) T1 시작 — `delete_job`이 `owner: User`를 받게 한다. 라우터가 `CurrentUser`를 읽지 않고 그대로 넘기기 위해서다.
- ✔ T1 완료 — `services/job_service.py`, `tests/test_job_service.py`(호출 9곳), `tests/integration/test_job_service.py`. ruff 통과, 단위 326개·통합 26개 통과.
- ■ 1단계 완료 — 다음: 2단계 T2(라우터 연결과 문서)
- ▶ 2단계 (순차) T2 시작 — `DELETE /api/v1/jobs/{job_id}`를 연결하고 라우터 테스트·문서를 갱신한다.
- ✔ T2 완료 — `routers/job_router.py`, `tests/test_job_router.py`(삭제 테스트 6개), README, `backend/CLAUDE.md`, `docs/design-notes.md`(5.6, 5.7, 6.1 대가), `docs/roadmap.md`. ruff 통과, 단위 332개 통과. 변이 검사: `response_class` 제거, 갱신 실패를 404로 바꾸지 않음 — 둘 다 테스트가 실패한다.
- 직접 호출(로컬 MongoDB 임시 DB `k8s_lab_manual_check`, 확인 후 삭제): 대문자 ID 404 → 삭제 204(`content-type` 없음) → 재삭제 404 → 상세 404 → 토큰 없이 401 → 같은 이름 재생성 201. `/redoc` 200, OpenAPI 삭제 응답 `{204, 401, 404, 500}`과 404 example `job_not_found` 확인.

## spec과 달라진 점
- 없음

## 완료 체크리스트
- [x] `uv run ruff check .`, `uv run ruff format .` 통과
- [x] 레이어 규칙·에러 표현 준수
- [x] spec의 정상 케이스와 에러 케이스를 `/docs`에서 직접 호출해 확인
- [x] `uv run pytest`, `uv run pytest -m integration` 통과
- [x] `/redoc`에서 요청·응답 example 확인
- [x] README API 표, `backend/CLAUDE.md` 고유 모듈 갱신
- [x] task.md 체크리스트 모두 완료

## 메모
- plan·task와 다른 구현: 통합 테스트(`tests/integration/test_job_service.py`)에 `_user` 헬퍼 대신 모듈 상수 `_ALICE`를 뒀다. 유저가 필요한 곳이 동시 삭제 테스트 한 곳뿐이다.
