# IMPLEMENT: api-job-get

## 진행 기록
- ▶ 1단계 (순차) T1 시작 — 저장소에 job ID 형식 검사(`_to_object_id`)와 단건 조회를 만들고, `soft_delete`도 같은 검사를 쓰게 한다.
- ✔ T1 완료 — `repository/job_repository.py`(`_to_object_id`, `find_active_by_id`, `soft_delete` 변경), `tests/fakes.py`, `tests/test_job_repository.py`(새 파일), `tests/integration/test_job_repository.py`. 단위 315개, 통합 25개 통과.
  - 독립 리뷰: 끝 줄바꿈 케이스가 23자 + `\n`이라 길이 때문에 이미 거절돼, 검사를 `re.match(r"^...$")`로 바꿔도 통과했다. 24자 + `\n`으로 고쳤고, 같은 변이에서 실패함을 확인했다. `ObjectId.is_valid`로 바꾸는 변이는 대문자 테스트 4개가 잡았다.
- ■ 1단계 완료 — 다음: 2단계 T2 (job 서비스의 상세)

## spec·plan과 달라진 점
- 없음.

## 완료 체크리스트
- [ ] `uv run ruff check .`, `uv run ruff format .` 통과
- [ ] 레이어 규칙·에러 표현(`ErrorEnum`) 준수
- [ ] spec의 정상·에러 케이스를 `/docs`에서 직접 실행해 확인
- [ ] `uv run pytest`, `uv run pytest -m integration` 통과(에러 표의 행마다 테스트)
- [ ] `/redoc`에서 요청·응답 example이 실제 값으로 보임
- [ ] README API 표, `backend/CLAUDE.md` 고유 모듈 갱신
- [ ] task.md 체크리스트 모두 완료

## 메모
