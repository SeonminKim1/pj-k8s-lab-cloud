# IMPLEMENT: api-workspace-lifecycle

## 진행 기록
- ✔ T1 service: `WorkspaceService.stop_workspace`·`start_workspace`와 공통 `_set_desired_state`(조회 → 같은 값이면 쓰지 않음 → `set_desired_state` → 사라짐·정리 중이면 404). 가짜 저장소에 `set_desired_state`(값이 바뀔 때만 `generation` 증가)와 경합 흉내용 `next_set_result`. service 테스트 추가(중지·시작 관련 24개), 전체 716개 통과. 리뷰 반영: 정상 케이스의 기대 status를 enum 값 변환 대신 리터럴로
- ✔ T2 router: `POST /{name}/stop`·`/start`(200 `WorkspaceResponse`, 404만 엔드포인트에, 에러 문서 경로는 012 spec). router 테스트 8개(200·멱등 generation, 404 다섯 가지 같은 본문, 401, 본문·쿼리 무시, OpenAPI), 전체 724개 통과. 리뷰 반영: `backend/CLAUDE.md` `error_response.py` 항목의 404 대상에 중지·시작 추가, 에러 문서 상수를 기존 상수 옆으로
- ✔ T3 클러스터 테스트 `test_stop_and_start`(API 서비스 계정 권한): 생성 → `Running` → exec로 PVC에 파일 쓰기 → 중지 → `Stopped`·Pod 없음·PVC uid 같음 → 중지 반복(200, generation 그대로) → 시작 → `Running`·새 Pod에서 파일 읽힘·PVC uid 같음. k3d 실측 23~26초, 모듈 5개 38초
- ✔ T4 문서: README API 표 두 줄, `backend/CLAUDE.md` `workspace_service.py` 항목, `docs/roadmap.md`(3단계 완료, 14/22), `docs/design-notes.md` 12장(12.1 API 모양, 12.2 멱등 기준과 클러스터 테스트의 한계)과 "한눈에 보기" 한 줄. 로컬 API·operator로 HTTP 직접 확인(아래 메모)
- ✔ 코드 리뷰 반영(`/code-review`): 같은 값이면 쓰지 않던 분기를 없앴다. 조회와 쓰기 사이에 다른 요청이 끼면(시작 뒤 중지) 나중 요청이 건너뛰어져 사라진다. 이제 항상 `set_desired_state`를 부르고, 같은 값 merge patch가 generation을 올리지 않아 멱등이다. 겹친 요청 단위 테스트 추가(옛 코드에서 실패 확인), 멱등 테스트는 "쓰되 generation 그대로"로, 클러스터 테스트 주석은 "같은 값 patch가 generation을 올리지 않음을 실제로 확인"으로 고쳤다

## spec과 달라진 점
- **같은 값도 쓴다(코드 리뷰)**: spec "비즈니스 로직 단계" 3단계(같으면 쓰지 않음)를 없앴다. "같은 값도 쓰는 이유"를 spec에 더했다
- **반복 중지의 클러스터 확인 범위(T3 리뷰)**: 같은 값의 merge patch도 generation을 올리지 않아, 서비스가 쓰지 않는 분기는 클러스터 테스트로 가려낼 수 없다. spec "테스트 범위"를 "클러스터는 200·변화 없음만, 분기는 단위 테스트"로 고쳤다

## 완료 체크리스트
- [x] `uv run ruff check .`, `uv run ruff format .` 통과
- [x] 레이어 규칙·에러 표현 준수(라우터는 서비스 한 줄, 새 `ErrorEnum` 없음)
- [x] 로컬 API·operator에 HTTP로 중지·시작을 직접 호출해 확인
- [x] `uv run pytest`, `uv run pytest -m k8s tests/k8s/test_workspace_api.py` 통과
- [x] `/redoc`·OpenAPI에서 두 경로의 응답 example 확인
- [x] README API 표, `backend/CLAUDE.md`, `docs/roadmap.md`, `docs/design-notes.md` 갱신
- [x] task.md 체크리스트 모두 완료

## 메모
- HTTP 직접 확인(로컬 API + operator, k3d): 생성 → `running`(약 14초) → 중지 200(`desired_state=stopped`, `status=running`) → 2초 뒤 `stopped` → 중지 반복 200 → 시작 200(`running`/`stopped`) → 8초 뒤 `running`. 없는 이름 404, 토큰 없음 401, 삭제 직후(정리 중) 중지 404. operator 로그에 에러 없음
