# console/CLAUDE.md
`console/`(웹 콘솔)에만 해당하는 내용을 둔다. 프로젝트 개요·서비스 요구사항은 루트 `CLAUDE.md`, 어느 React 프로젝트에도 맞는 규칙은 아래 스택 파일에 있다.

스택 규칙: @../.claude/stacks/react.md

- 스택 파일의 경로·명령은 이 폴더 기준이다(`src/` = `console/src/`, 확인 명령은 `console/`에서 실행).
- 기능 문서는 루트 `docs/NNN-<feature-name>/`에 둔다.
- 스택: React + TypeScript(Vite) + react-router, 스타일링 CSS Modules, 배포 미정. API 계약은 백엔드 OpenAPI(`/openapi.json`)를 따른다.

## 고유 모듈
(경로 + 역할 한 줄 + 함께 고쳐야 하는 곳. 기능을 구현하며 채운다)
