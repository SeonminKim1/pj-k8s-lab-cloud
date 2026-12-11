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
export JWT_SECRET_KEY=$(openssl rand -hex 32)       # 필수. 없거나 32바이트 미만이면 기동 실패
cd backend && uv run uvicorn src.main:app --reload   # → http://localhost:8000/docs
cd backend && uv run ruff check . && uv run ruff format . && uv run pytest
```

**통합 테스트**: 동시성 규칙(개수 제한, 이름·이메일 중복)과 가입·로그인 흐름은 실제 MongoDB로 확인한다. 기본 `pytest`에서는 빠진다.

```sh
docker run -d --name k8s-lab-mongo -p 127.0.0.1:27017:27017 mongo:8   # 처음 한 번
cd backend && uv run pytest -m integration   # -m 없이 경로만 주면 모두 제외된다
```

- 테스트 전용 DB `k8s_lab_test`를 쓰고 테스트마다 비운다. 개발 DB(`k8s_lab`)는 건드리지 않는다.
- 다른 MongoDB를 쓰려면 `MONGODB_TEST_URL`을 지정한다.

| 환경 변수 | 기본값 | 설명 |
|---|---|---|
| `MONGODB_URL` | `mongodb://localhost:27017` | MongoDB 접속 URL |
| `MONGODB_DB_NAME` | `k8s_lab` | DB 이름 |
| `MONGODB_TIMEOUT_MS` | `5000` | MongoDB 서버를 찾는 최대 대기 시간(ms). 넘으면 기동 실패 |
| `PASSWORD_HASH_CONCURRENCY` | `4` | 동시에 도는 비밀번호 해시·검증 수(해시 전용 스레드 수). 해시 한 번에 메모리 64MiB를 쓰고, 워커 프로세스마다 따로 센다 |
| `JWT_SECRET_KEY` | 없음(필수) | access token 서명 키(HS256). UTF-8 32바이트 이상. 바꾸면 발급된 토큰이 모두 무효가 된다 |
| `JWT_EXPIRE_MINUTES` | `60` | access token 만료(분). 1~1440 |

| Method | Path | 설명 |
|---|---|---|
| POST | `/api/v1/auth/signup` | 가입. 유저 정보만 돌려주고 토큰은 주지 않는다 |
| POST | `/api/v1/auth/login` | 로그인. access token(JWT) 발급 |
| GET | `/api/v1/users/me` | 내 정보 조회(Bearer 토큰 필요) |
| POST | `/api/v1/jobs` | job 생성(Bearer 토큰 필요). DB에만 기록하고 `pending`으로 바로 응답 |
| GET | `/api/v1/jobs` | 내 job 목록(Bearer 토큰 필요). 삭제되지 않은 것 전체를 최신순으로, `status`로 거르기 |
| GET | `/api/v1/jobs/{job_id}` | 내 job 상세(Bearer 토큰 필요). 없음·남의 것·삭제됨·잘못된 ID는 같은 404 |
| DELETE | `/api/v1/jobs/{job_id}` | 내 job 삭제(Bearer 토큰 필요). soft delete 후 본문 없이 204, 클러스터 정리는 operator. 없음·남의 것·삭제됨·잘못된 ID는 같은 404 |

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
