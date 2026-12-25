# IMPLEMENT: api-usage

## 진행 기록
- ▶ 1단계 (병렬) T1, T2 시작 — 요청·응답 타입과 저장소 읽기 메서드. 하나씩 진행한다.
- ✔ T1 완료 — `schemas/usage_request.py`, `schemas/usage_response.py`, `tests/test_usage_schemas.py`. 단위 942개 통과. 필드 이름 `date`가 타입을 가려 `dt.date`로 적었다. 리뷰: 고칠 것 없음. "금액은 항상 두 자리"는 스키마가 아니라 T3 `to_amount`가 지키므로 T3 테스트 목록에 넣었다.
- ✔ T2 완료 — `daily_usage_repository.py`의 `list_for_owner`, 통합 테스트 셋(달 경계, 다른 유저 제외, 행 없음). 단위 942개, 통합 76개 통과. 리뷰: 고칠 것 없음.
- ■ 1단계 완료 — 다음: 2단계 T3 (합계 순수 함수와 서비스)
- ✔ T3 완료 — `services/usage_summary.py`, `services/usage_service.py`와 테스트 둘. 단위 970개, 통합 76개 통과. 테스트가 `9999-12-31`에서 하루를 더해 넘치는 버그를 잡아 날짜를 일(日)로 만들게 고쳤다. 리뷰: 코드는 고칠 것 없음, `summarize_month` 인자가 plan과 달라 plan에 변경 섹션을 남겼다.
- ■ 2단계 완료 — 다음: 3단계 T4 (router 연결)
- ✔ T4 완료 — `routers/usage_router.py`, `dependencies.py`, `main.py`, router·의존성·통합 테스트. 단위 985개, 통합 77개 통과. 로컬 서버로 정상·빈 달·윤년 2월·400·401, `/openapi.json`, `/redoc` 확인(개발 DB를 0003으로 올림). 리뷰: 고칠 것 없음. 라우터가 넘기는 유저·달 확인을 추가했다. 공용 `ERROR_400` example(`user_invalid_email`)은 workspace 라우터와 같은 기존 방식이라 그대로 둔다.
- ■ 3단계 완료 — 다음: 4단계 T5 (문서)
- ✔ T5 완료 — README API 표, `backend/CLAUDE.md` 고유 모듈, `docs/design-notes.md` 19절과 "한눈에 보기", `docs/roadmap.md` 현재 상태와 6단계 완료. `docs/overview.md` 6단계 행은 이미 사용량 조회 API를 포함해 고치지 않았다.
- ■ 4단계 완료 — 모든 작업 끝. 다음: `/code-review`

## spec과 달라진 점
- 없음

## 완료 체크리스트
- [x] `uv run ruff check .`, `uv run ruff format .` 통과
- [x] 레이어 규칙·에러 표현 준수(라우터는 서비스 호출 하나, 새 `ErrorEnum` 없음)
- [x] 로컬 서버에 정상(이번 달, 윤년 2월)·400·401 직접 호출
- [x] `uv run pytest`(985개), `uv run pytest -m integration`(77개) 통과
- [x] `/openapi.json`에서 요청·응답 example이 실제 값(테스트로 고정), `/redoc` 200
- [x] README API 표, `backend/CLAUDE.md`, design-notes, roadmap 갱신
- [x] task.md 체크리스트 모두 완료

## 메모
- 공용 `ERROR_400`의 example이 `user_invalid_email`이라 이 API의 `/docs` 400 example도 그렇게 보인다. workspace 라우터와 같은 기존 방식이라 두었다.
- 개발 DB를 0002 → 0003으로 올렸고, 확인용 가입 유저(`usage-check-*@example.com`)가 하나 남아 있다.
