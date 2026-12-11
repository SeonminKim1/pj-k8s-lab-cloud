# IMPLEMENT: api-job-get

## 진행 기록
- ▶ 1단계 (순차) T1 시작 — 저장소에 job ID 형식 검사(`_to_object_id`)와 단건 조회를 만들고, `soft_delete`도 같은 검사를 쓰게 한다.
- ✔ T1 완료 — `repository/job_repository.py`(`_to_object_id`, `find_active_by_id`, `soft_delete` 변경), `tests/fakes.py`, `tests/test_job_repository.py`(새 파일), `tests/integration/test_job_repository.py`. 단위 315개, 통합 25개 통과.
  - 독립 리뷰: 끝 줄바꿈 케이스가 23자 + `\n`이라 길이 때문에 이미 거절돼, 검사를 `re.match(r"^...$")`로 바꿔도 통과했다. 24자 + `\n`으로 고쳤고, 같은 변이에서 실패함을 확인했다. `ObjectId.is_valid`로 바꾸는 변이는 대문자 테스트 4개가 잡았다.
- ■ 1단계 완료 — 다음: 2단계 T2 (job 서비스의 상세)
- ▶ 2단계 (순차) T2 시작 — 라우터가 서비스 함수 하나만 부르도록 `JobService.get_job`을 더한다.
- ✔ T2 완료 — `services/job_service.py`(`get_job`), `tests/test_job_service.py`(정상 1개, 없음·남의 것·삭제됨 3개). 단위 319개 통과.
  - 독립 리뷰: 고칠 것 없음. 변이(`owner.id` 하드코딩·다른 필드, 다른 에러, None 반환, 응답 변환 누락)를 모두 테스트가 잡았다.
- ■ 2단계 완료 — 다음: 3단계 T3 (라우터 연결과 에러 표·문서 확인)
- ▶ 3단계 (순차) T3 시작 — `GET /api/v1/jobs/{job_id}`를 연결하고, 400 문서를 입력을 검증하는 엔드포인트로 옮긴다.
- ✔ T3 완료 — `routers/job_router.py`(`GET "/{job_id}"`, `ERROR_400` 이동), `schemas/error_response.py`(`ERROR_404`), `schemas/job_request.py`(`JobIdPath`), `tests/test_job_router.py`(상세 7개), `tests/integration/test_job_api.py`(HTTP 생성 → 상세, 대문자 ID 404), README·`backend/CLAUDE.md`·design-notes(5.5)·로드맵. 단위 326개, 통합 26개 통과.
  - 라우터 테스트의 대문자 ID 케이스는 뺐다. 가짜 ID가 숫자뿐이라 대문자로 바꿔도 같은 값이고, 가짜 저장소는 형식 검사를 하지 않는다. 독립 리뷰에서 라우터에 `job_id.lower()` 변이를 넣으면 통합 테스트만 실패함을 확인했다.
  - 독립 리뷰: 고칠 것 없음. 변이(경로 `pattern`·길이 제약, `ERROR_400` 라우터 수준 복귀, `ERROR_404` 누락, 소유자 바꿈)를 모두 테스트가 잡았다.
  - `/redoc`·직접 호출 확인: 서버 실행 명령이 승인되지 않아 사용자가 직접 확인했다. 문제없음.
- ■ 3단계 완료 — 모든 작업 완료. 다음: `/code-review`
- `/code-review` 반영:
  - 숫자뿐인 ObjectId(약 10만 번에 한 번)는 대문자로 바꿔도 같아 대문자 ID 통합 테스트가 우연히 실패할 수 있었다. 통합 테스트는 영문자가 든 ID를 쓰게 고정했다.
  - 가짜 저장소가 형식 검사 없이 문자열만 비교해, 검사가 느슨해져도 기본 `pytest`의 라우터 테스트가 잡지 못했다. 가짜도 `_to_object_id`를 거쳐 변환된 값으로 찾게 하고, 가짜 ID에 영문자를 넣어 라우터 테스트에 대문자 케이스를 되살렸다. `ObjectId.is_valid` 변이가 이제 기본 테스트 3개에 걸린다.

## spec·plan과 달라진 점
- 없음.

## 완료 체크리스트
- [x] `uv run ruff check .`, `uv run ruff format .` 통과
- [x] 레이어 규칙·에러 표현(`ErrorEnum`) 준수
- [x] spec의 정상·에러 케이스를 `/docs`에서 직접 실행해 확인
- [x] `uv run pytest`, `uv run pytest -m integration` 통과(에러 표의 행마다 테스트)
- [x] `/redoc`에서 요청·응답 example이 실제 값으로 보임
- [x] README API 표, `backend/CLAUDE.md` 고유 모듈 갱신
- [x] task.md 체크리스트 모두 완료

## 메모
- `delete_job`은 `owner_id`를 받고 `get_job`·`list_jobs`는 `User`를 받는다. `api-job-delete`에서 API용 인자를 맞출지 정한다.
