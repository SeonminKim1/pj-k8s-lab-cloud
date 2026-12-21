# console/CLAUDE.md

`console/`(웹 콘솔)에만 해당하는 내용을 둔다. 프로젝트 개요·서비스 요구사항은 루트 `CLAUDE.md`, 어느 React 프로젝트에도 맞는 규칙은 아래 스택 파일에 있다.

스택 규칙: @../.claude/stacks/react.md

- 스택 파일의 경로·명령은 이 폴더 기준이다(`src/` = `console/src/`, 확인 명령은 `console/`에서 실행).
- 기능 문서는 루트 `docs/NNN-<feature-name>/`에 둔다.
- 스택: React + TypeScript(Vite) + react-router, 스타일링 CSS Modules, 배포 미정. API 계약은 백엔드 OpenAPI(`/openapi.json`)를 따른다.

## 콘솔 공통 규칙

- **토큰 보관**: access token과 만료 시각(받은 시각 + `expires_in`)을 `localStorage`에 둔다. 만료가 지난 토큰은 API를 부르기 전에 버린다. XSS가 나면 토큰이 읽히는 대가를 받아들이므로, HTML을 직접 넣는 코드(`dangerouslySetInnerHTML`)와 외부 스크립트를 쓰지 않는다.
- **인증 실패**: 어느 API든 401 `auth_invalid_token`이면 토큰을 지우고 로그인 화면으로 보낸다. 로그인 실패 401(`user_invalid_credentials`)은 해당하지 않는다.
- **API 출처**: 콘솔과 API는 같은 출처다. 개발은 Vite 프록시로 `/api`를 백엔드에 넘기고, 배포는 같은 호스트에서 경로로 나눈다. 백엔드에 CORS를 두지 않는다.

## 고유 모듈

(경로 + 역할 한 줄 + 함께 고쳐야 하는 곳. 기능을 구현하며 채운다)
