# backend/CLAUDE.md
`backend/`(API + operator)에만 해당하는 내용을 둔다. 프로젝트 개요·서비스 요구사항은 루트 `CLAUDE.md`, 어느 FastAPI 프로젝트에도 맞는 규칙(레이어, 의존성 주입, 에러 처리, 테스트 등)은 아래 스택 파일에 있다.

스택 규칙: @../.claude/stacks/fastapi.md

- 스택 파일의 경로·명령은 이 폴더 기준이다(`src/` = `backend/src/`, 확인 명령은 `backend/`에서 실행).
- 기능 문서는 루트 `docs/NNN-<feature-name>/`에 둔다(`backend/docs/`를 만들지 않는다).
- **테스트 예외**: DB 제약으로 지키는 동시성 규칙(개수 제한, 이름 중복 등)은 실제 MongoDB에 붙는 통합 테스트로 확인한다. `@pytest.mark.integration`을 달고 기본 `uv run pytest`에서는 제외한다.

## 고유 모듈
(경로 + 역할 한 줄 + 함께 고쳐야 하는 곳. 기능을 구현하며 채운다)
- `src/core/db/mongodb.py`: MongoDB 클라이언트·DB (`MONGODB_URL`, `MONGODB_DB_NAME`)
- `src/services/k8s_service.py`: Kubernetes 래퍼. operator만 쓴다
