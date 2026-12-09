# pj-k8s-lab-cloud
JupyterLab 실습 환경을 만들어 브라우저로 바로 접속하고, 쓴 만큼 초 단위로 과금되며, 안 쓰면 자동으로 멈추는 멀티테넌트 플랫폼.

- 설계: `docs/overview.md` / 진행: `docs/roadmap.md`
- 개발 프로세스(SDD): `.claude/skills/sdd-feat/process.md` — 기능은 `/sdd-feat <기능 설명>`으로 진행

```sh
git submodule update --init   # .claude (ai-shared-dev-toolkit)
```

## backend
API + operator. Python 3.11+, uv, MongoDB, Kubernetes(k3s).

```sh
cd backend && uv sync
cd backend && uv run uvicorn src.main:app --reload   # → http://localhost:8000/docs
cd backend && uv run ruff check . && uv run ruff format . && uv run pytest
```

| 환경 변수 | 기본값 | 설명 |
|---|---|---|
| `MONGODB_URL` | `mongodb://localhost:27017` | MongoDB 접속 URL |
| `MONGODB_DB_NAME` | `k8s_lab` | DB 이름 |
| `MONGODB_TIMEOUT_MS` | `5000` | MongoDB 서버를 찾는 최대 대기 시간(ms). 넘으면 기동 실패 |

| Method | Path | 설명 |
|---|---|---|

(기능을 구현할 때마다 추가. 코드 규칙: `.claude/stacks/fastapi.md`)

## console
웹 콘솔. Node.js 20.19+ (또는 22.12+), npm.

```sh
cd console && npm install
cd console && npm run dev   # → http://localhost:5173
cd console && npm run lint && npm run format && npm run typecheck && npm test
cd console && npm run build && npm run preview
```

| 환경 변수 | 기본값 | 설명 |
|---|---|---|

(`VITE_` 접두사만 브라우저에 노출된다. 비밀 값은 넣지 않는다)

| 경로 | 설명 |
|---|---|

(기능을 구현할 때마다 추가. 코드 규칙: `.claude/stacks/react.md`. 배포: 미정, 빌드 `npm run build` → `dist`)
