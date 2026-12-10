# IMPLEMENT: domain-user

## 진행 기록
- ▶ 1단계 (병렬) T1, T2 시작 — 다른 작업이 기대는 모델·입력 타입과 해시 함수를 먼저 만든다. 하나씩 진행한다.
- ✔ T1 완료 — `models/user_models.py`, `tests/test_user_models.py`, `email-validator` 추가. 테스트 91개 통과.
  - 독립 리뷰: 고칠 것 없음. 앞뒤 공백 정책을 묻는 제안에 사용자가 "서버와 화면 둘 다 정리"로 결정. `normalize_email`과 가입 검증에서 공백을 지운다.

- ✔ T2 완료 — `services/password_hashing.py`, `ErrorEnum` 2개, `tests/test_password_hashing.py`, `argon2-cffi` 추가. 테스트 96개 통과.
  - 독립 리뷰 반영: 비ASCII 해시에서 `UnicodeEncodeError`가 올라와 500이 나던 것을 `ValueError` 계열까지 잡아 False로. "DB의 해시는 신뢰한다"를 plan 리스크에 추가.

## spec과 달라진 점
- T1: 이메일 앞뒤 공백을 서버에서도 지운다(`normalize_email`, 가입 검증 전). spec·plan 반영.

## 완료 체크리스트
- [ ] `uv run ruff check .`, `uv run ruff format .` 통과
- [ ] 레이어 규칙·에러 표현(`ErrorEnum`) 준수
- [ ] spec의 정상·에러 케이스를 서비스·통합 테스트로 확인(라우터가 없어 `/docs` 확인 대상 없음)
- [ ] `uv run pytest`, `uv run pytest -m integration` 통과
- [ ] README 환경 변수 표, `backend/CLAUDE.md` 고유 모듈, `docs/overview.md` 갱신
- [ ] task.md 체크리스트 모두 완료

## 메모
