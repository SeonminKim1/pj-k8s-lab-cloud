# IMPLEMENT: api-workspace-access

## 진행 기록
- ▶ 1단계 (병렬) T1, T2 시작 — 응답에 `url`·상세 `token`을 더하고, Secret 읽기를 읽기 전용 클래스로 나눈다. 확인은 T1 → T2 순서로 받는다.
- ✔ T1 완료 — `schemas/workspace_response.py`(`url`, `WorkspaceDetailResponse`, example), `test_workspace_schemas.py`. 생성 응답이 `url: null`을 갖게 되어 `test_workspace_router.py`의 기대값 한 줄을 고쳤다. 테스트 806개 통과.
- ✔ T2 완료 — `services/k8s_service.py`(`call_converted` 추출, `K8sSecretService`, `K8sService`가 주입받아 넘겨줌), `core/dependencies.py`(`build_k8s_secret_service`), `workspace_access.py` 주석. 토큰 테스트를 `K8sSecretService`로 옮기고 읽기 실패의 메시지 지우기 테스트를 더했다. 단위 809개, `tests/k8s/test_workspace_notebook.py` 3개 통과(operator 회귀 없음).
- ■ 1단계 완료 — 다음: 2단계 T3(상세가 토큰을 읽어 `WorkspaceDetailResponse`를 돌려줌).
- ✔ T3 완료 — `workspace_service.py`(생성자 `secrets`, 상세가 CR uid로 토큰을 읽음), `dependencies.py`(`get_k8s_secret_service`, `get_workspace_service` 연결), `tests/fakes.py`(`FakeSecretService`, `put(url=)`), 서비스 테스트 4개 추가와 404에서 Secret을 읽지 않는 확인. 라우터 테스트 fixture와 `tests/k8s/test_workspace_api.py` fixture에 새 인자를 넘겼고, 그곳의 상세 비교를 `token` 제외로 바꿨다(API 권한 Secret 조회가 403 없이 null). 단위 814개, `test_workspace_api.py` 5개 통과.
- ■ 2단계 완료 — 다음: 3단계 T4(라우터 반환 타입·`Cache-Control`, 라우터·OpenAPI 테스트, JupyterLab 접속 클러스터 테스트, 문서).
- ✔ T4 완료 — `workspace_router.py`(상세 반환 타입 `WorkspaceDetailResponse`, 200에만 `Cache-Control: no-store`, example·description), `test_workspace_router.py`(접속 값·헤더, Secret 실패 500, OpenAPI 스키마), `tests/k8s/test_workspace_notebook.py`(`test_detail_api_opens_lab`: API 서비스 계정 권한의 상세 → `{url}lab?token=` 200, 토큰 없으면 302 login). 문서: `backend/CLAUDE.md`, README API 표, 010 spec(응답 표·상세·넘김 규칙), 013 spec 넘김 규칙. 단위 817개, 클러스터 전체(`pytest -m k8s`) 91개 통과.

## spec과 달라진 점
- 없음.

## plan과 달라진 점
- `dependencies.py`의 `get_k8s_secret_service`·`get_workspace_service` 연결을 T4에서 T3으로 당겼다. `WorkspaceService` 생성자가 바뀌어 T3에서 연결하지 않으면 앱 조립이 깨진다. T3 동안 라우터는 아직 `WorkspaceResponse`로 선언돼 FastAPI가 `token`을 걸러 낸다(T4에서 바꾼다).
- 상세 OpenAPI 확인(200 스키마가 `WorkspaceDetailResponse`, 목록 항목에 `token` 없음)은 `test_openapi.py`가 아니라 엔드포인트별 OpenAPI 테스트가 모여 있는 `test_workspace_router.py`의 `test_get_openapi`에 넣었다.
- 상세 모델 생성 함수는 `from_workspace(workspace, token=...)`이 아니라 `WorkspaceDetailResponse.from_workspace_with_token`이다. 상속한 `from_workspace`를 다른 시그니처로 덮어쓰지 않기 위해서다.

## 완료 체크리스트
- [x] `uv run ruff check .`, `uv run ruff format .` 통과
- [x] 레이어 규칙(Router → Service → Repository)·`ErrorEnum` 준수(새 에러 코드 없음)
- [ ] `/docs`에서 상세·목록을 직접 호출해 `url`·`token`·`Cache-Control` 확인 — 실행 서버(DB·클러스터)로는 하지 않았다. 같은 동작을 `TestClient` 테스트와 클러스터 테스트(`test_detail_api_opens_lab`)로 확인했다
- [x] `uv run pytest`(817개), `uv run pytest -m k8s`(91개) 통과
- [x] `/redoc` example: 상세 200 example이 `WORKSPACE_DETAIL_RESPONSE_EXAMPLE`(실제 형식의 url·token)이고 스키마를 통과함을 테스트로 확인
- [x] README API 표, `backend/CLAUDE.md`, 010·013 spec, `docs/design-notes.md`(15장, "한눈에 보기"), `docs/roadmap.md` 갱신
- [x] task.md 체크리스트 모두 완료

## 메모
