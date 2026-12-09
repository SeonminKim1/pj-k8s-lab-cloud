# backend/CLAUDE.md
`backend/`(API + operator)에만 해당하는 내용을 둔다. 프로젝트 개요·서비스 요구사항은 루트 `CLAUDE.md`, 어느 FastAPI 프로젝트에도 맞는 규칙(레이어, 의존성 주입, 에러 처리, 테스트 등)은 아래 스택 파일에 있다.

스택 규칙: @../.claude/stacks/fastapi.md

- 스택 파일의 경로·명령은 이 폴더 기준이다(`src/` = `backend/src/`, 확인 명령은 `backend/`에서 실행).
- 기능 문서는 루트 `docs/NNN-<feature-name>/`에 둔다(`backend/docs/`를 만들지 않는다).
- **테스트 예외**: DB 제약으로 지키는 동시성 규칙(개수 제한, 이름 중복 등)은 실제 MongoDB에 붙는 통합 테스트로 확인한다. `@pytest.mark.integration`을 달고 기본 `uv run pytest`에서는 제외한다.

## 고유 모듈
(경로 + 역할 한 줄 + 함께 고쳐야 하는 곳. 기능을 구현하며 채운다)
- `src/core/db/mongodb.py`: MongoDB 클라이언트·DB (`MONGODB_URL`, `MONGODB_DB_NAME`, `MONGODB_TIMEOUT_MS`)
- `src/core/dependencies.py`: 실제 객체 조립(DB → 저장소 → 서비스). DB는 `main.py` lifespan이 `app.state.db`에 둔다
- `src/core/clock.py`: 현재 시각(`Clock`). 서비스에 생성자로 주입한다. 밀리초 맞춤은 `truncate_to_millis`에서만 한다
- `src/models/k8s_names.py`: 유저 ID·job 이름·이미지 참조 형식 규칙의 유일한 정의. 요청 스키마도 `UserId`·`JobName`으로 검증해야 한다
- `src/models/job_models.py`: job 문서, 템플릿 입력, 크기 프리셋(`SIZE_PRESETS`), `MAX_JOBS_PER_USER`
  - 타입을 추가하면 `JobType`, 템플릿 모델, `services/job_templates.py`의 생성 함수를 함께 늘린다
- `src/services/job_templates.py`: 템플릿 → 매니페스트(순수 함수). 서버 고정 이미지 `NOTEBOOK_IMAGE`, operator 라벨 상수
- `src/services/job_service.py`: job 생성(슬롯 순회)·삭제 규칙
- `src/repository/job_repository.py`: `jobs` 접근. ObjectId 변환·새 ID 생성은 여기서만. 부분 유니크 인덱스(`uniq_owner_slot`, `uniq_owner_name`) 충돌을 내부 예외로 바꾼다. `resources`는 라벨 키에 점이 있어 통째로만 읽고 쓴다(경로 조회·부분 수정 금지)
- `src/services/k8s_service.py`: Kubernetes 래퍼. operator만 쓴다
