# IMPLEMENT: api-auth

## 진행 기록
- ▶ 1단계 (순차) T1 시작 — 라우터가 쓸 요청·응답·에러 스키마, 새 `ErrorEnum`, 검증 에러 → 필드별 코드 매핑을 먼저 만든다.
- ✔ T1 완료 — `schemas/auth_request.py`, `auth_response.py`, `user_response.py`, `error_response.py`, `common_response.py`, `core/exception/validation.py`, `ErrorEnum` 3개, `tests/test_validation.py`, `tests/test_common_response.py`. 테스트 128개 통과.
  - 독립 리뷰 반영: `created_at`이 Pydantic 기본 직렬화로 마이크로초 6자리(`.123000Z`)로 나가 example·"밀리초" 설명과 달랐다. 응답 시각 타입 `ResponseDatetime`(UTC·밀리초·`Z`)을 `schemas/common_response.py`에 두었다(plan에 없던 파일, 이후 job 응답도 쓴다). 깨진 JSON의 `loc`이 `("body",)`로도 온다는 실측에 맞춰 주석을 고쳤다.

## spec과 달라진 점
- 없음.

## 완료 체크리스트
- [ ] `uv run ruff check .`, `uv run ruff format .` 통과
- [ ] 레이어 규칙·에러 표현(`ErrorEnum` / 상태 코드) 준수
- [ ] spec의 정상·에러 케이스를 `/docs`에서 직접 호출해 확인
- [ ] `uv run pytest`, `uv run pytest -m integration` 통과
- [ ] `/redoc`에서 요청·응답 example이 실제 값으로 보임
- [ ] README API 표·환경 변수 표 갱신
- [ ] task.md 체크리스트 모두 완료

## 메모
