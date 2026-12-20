# IMPLEMENT: api-usage

## 진행 기록
- ▶ 1단계 (병렬) T1, T2 시작 — 요청·응답 타입과 저장소 읽기 메서드. 하나씩 진행한다.
- ✔ T1 완료 — `schemas/usage_request.py`, `schemas/usage_response.py`, `tests/test_usage_schemas.py`. 단위 942개 통과. 필드 이름 `date`가 타입을 가려 `dt.date`로 적었다. 리뷰: 고칠 것 없음. "금액은 항상 두 자리"는 스키마가 아니라 T3 `to_amount`가 지키므로 T3 테스트 목록에 넣었다.
- ✔ T2 완료 — `daily_usage_repository.py`의 `list_for_owner`, 통합 테스트 셋(달 경계, 다른 유저 제외, 행 없음). 단위 942개, 통합 76개 통과. 리뷰: 고칠 것 없음.
- ■ 1단계 완료 — 다음: 2단계 T3 (합계 순수 함수와 서비스)
- ✔ T3 완료 — `services/usage_summary.py`, `services/usage_service.py`와 테스트 둘. 단위 970개, 통합 76개 통과. 테스트가 `9999-12-31`에서 하루를 더해 넘치는 버그를 잡아 날짜를 일(日)로 만들게 고쳤다. 리뷰: 코드는 고칠 것 없음, `summarize_month` 인자가 plan과 달라 plan에 변경 섹션을 남겼다.
- ■ 2단계 완료 — 다음: 3단계 T4 (router 연결)

## spec과 달라진 점
- 없음

## 완료 체크리스트
- [ ] `uv run ruff check .`, `uv run ruff format .` 통과
- [ ] 레이어 규칙·에러 표현 준수
- [ ] `/docs`에서 정상·에러 케이스 직접 호출
- [ ] `uv run pytest`, `uv run pytest -m integration` 통과
- [ ] `/redoc`에서 요청·응답 example이 실제 값으로 보임
- [ ] README API 표 등 관련 문서 갱신
- [ ] task.md 체크리스트 모두 완료

## 메모
