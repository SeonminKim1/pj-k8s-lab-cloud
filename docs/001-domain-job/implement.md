# IMPLEMENT: domain-job

## 진행 기록
- ▶ 1단계 (병렬) T1, T3 시작 — 다른 작업이 기대는 형식 규칙·모델과 에러·시계를 먼저 만든다. 하나씩 진행한다.
- ✔ T1 완료 — `models/k8s_names.py`, `models/job_models.py`, `tests/test_k8s_names.py`, `tests/test_job_models.py`. 테스트 39개 통과.
  - 독립 리뷰 반영: 이미지 태그 문법 검사·다이제스트 거절, `Job`의 namespace 일관성 검증, 시각은 시간대 있는 값만(`AwareDatetime`). 모델 검증 테스트(`test_job_models.py`)는 plan에 없던 파일로 추가.
- ✔ T3 완료 — `ErrorEnum` 3개, `core/clock.py`(`Clock`, `SystemClock`, `truncate_to_millis`), `tests/test_clock.py`. 테스트 41개 통과.
  - 독립 리뷰 반영: 한도 초과 메시지에서 숫자 10을 뺌(`MAX_JOBS_PER_USER`와 따로 놀지 않게).

## spec과 달라진 점
- 없음

## 완료 체크리스트
- [ ] `uv run ruff check .`, `uv run ruff format .` 통과
- [ ] 레이어 규칙·`ErrorEnum` 에러 표현 준수
- [ ] 정상·에러 케이스 확인: 서비스 테스트, 통합 테스트(`uv run pytest -m integration`)
- [ ] `uv run pytest` 통과(비즈니스 규칙마다 테스트 존재)
- [ ] `backend/CLAUDE.md` 고유 모듈, 루트 README 갱신(라우터가 없어 API 표·`/redoc` 확인은 해당 없음)
- [ ] task.md 체크리스트 모두 완료

## 메모
- 밀리초 맞춤은 `core/clock.truncate_to_millis` 한 곳에서만 한다. operator가 외부 시각(Ready 등)을 저장할 때도 이 함수를 쓴다. T6에서 `backend/CLAUDE.md` 고유 모듈에 적는다.
- 통합 테스트용 MongoDB: `docker run -d --name k8s-lab-mongo -p 127.0.0.1:27017:27017 mongo:8`
