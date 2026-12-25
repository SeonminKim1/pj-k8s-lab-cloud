# IMPLEMENT: api-workspace

## 진행 기록
- ▶ 1단계 (순차) T1 시작 — job·MongoDB를 지우고 이름 검증 코드·404 example을 workspace로 바꾼다
- ✔ T1 job·MongoDB 제거: 소스 7개·테스트 8개 삭제, lifespan에서 MongoDB 제거, `pymongo` 제거. `name` 검증 코드 `workspace_invalid_name`, `ERROR_404` example `workspace_not_found`. 단위 442·통합 13 통과. 리뷰 반영: lifespan 실패 테스트가 엔진 → 해시 풀 정리 순서도 확인
- ■ 1단계 완료 — 다음: 2단계 T2, T3 (스키마·상태 계산, 저장소 예외·에러 항목)
- ▶ 2단계 (병렬) T2, T3 시작 — 응답 상태 계산과 저장소 예외를 먼저 만든다
- ✔ T2 요청·응답 스키마: `WorkspaceStatusValue`·`DesiredStateValue`를 CR 값 목록에서 함수형 `StrEnum`으로 만들고, 소문자 변환은 `_to_response_value` 한 곳. 상태 계산 `response_status`, `reason`은 `failed`일 때만. 단위 474 통과
- ✔ T3 `NamespaceTerminating`·에러 항목: 403 `being terminated` 변환(이전 500), `WORKSPACE_LIMIT_EXCEEDED`·`NAME_DUPLICATED`·`NAME_DELETING`·`TENANT_NOT_READY`. 종료 중 네임스페이스는 finalizer로 붙잡아 클러스터에서 재현. `docs/008-domain-workspace-crd/spec.md` 에러 표 한 줄 갱신
- ■ 2단계 완료 — 다음: 3단계 T4 (workspace 서비스)
- ✔ T4 workspace 서비스: `Tenant` 확인 → 생성 → 예외 변환, 409 뒤 조회로 중복·정리 중 구분, 상세·삭제는 형식이 틀리면 쿠버네티스를 부르지 않고 404. 가짜 저장소는 admission 순서(한도 → 이름)를 흉내. 리뷰 반영: 정렬 테스트가 정렬 없이도 통과하던 것을 고치고 변이 3종으로 확인. 단위 517 통과
- ■ 3단계 완료 — 다음: 4단계 T5 (라우터 연결과 HTTP 테스트)
- ✔ T5 라우터 연결: 네 엔드포인트, `get_workspace_service`(쿠버네티스는 현재 유저 의존성과 분리). `api-job-*` 라우터 시나리오 이전(라우터 테스트 50개). k3d + 로컬 operator로 네 API 직접 호출 확인(생성 201 pending, 중복·형식 400, 404, 삭제 204 후 CR 사라짐). 단위 568·통합 13 통과
- ■ 4단계 완료 — 다음: 5단계 T6 (클러스터 테스트)
- ✔ T6 클러스터 테스트: API 서비스 계정 권한의 실제 저장소 + tenant operator로 한 바퀴, 정리 중 이름, 한도(정리 중 포함 10개), `Tenant` 재생성 확인. 이름이 겹친 생성(409)이 Quota를 약 5분(302초) 쓰는 것을 실측해 생성 전 이름 조회를 더함(유저 결정, spec 반영). 선조회를 빼면 한도 테스트가 실패하는 것 확인. 단위 570·클러스터 66 통과
- ■ 5단계 완료 — 다음: 6단계 T7 (문서 갱신)
- ✔ T7 문서 갱신: README API 표·MongoDB 안내 삭제, `backend/CLAUDE.md` 고유 모듈, overview·roadmap, design-notes 9장(이름이 겹친 생성의 Quota 사용, 정리 중 목록 표시)과 "한눈에 보기"
- ■ 6단계 완료 — 구현 끝. 완료 체크리스트 확인

## spec과 달라진 점
- T6: 이름이 겹친 생성(409)이 Quota를 약 5분 쓰는 것을 실측해(SPEC은 "잠깐"으로 봤다), 생성 전에 이름을 조회하도록 바꿨다. 에러 우선순위가 `Tenant` → 한도 → 이름에서 `Tenant` → 이름 → 한도로 바뀌었다. 유저 확인 후 SPEC "실패한 생성과 Quota"에 반영

## 완료 체크리스트
- [x] `uv run ruff check .`, `uv run ruff format .` 통과
- [x] 레이어 규칙·`ErrorEnum` 에러 표현 준수(작업별 독립 리뷰)
- [x] spec의 정상·에러 케이스를 직접 호출해 확인(T5, k3d + 로컬 operator, curl. 생성 201·중복 400·형식 400·목록·상세·404·삭제 204·401)
- [x] `uv run pytest`(570), `-m integration`(13), `-m k8s`(66) 통과
- [x] 요청·응답 example: OpenAPI 테스트가 example이 응답 모델과 같고 실제 요청으로 201·200이 나는지 확인(`/redoc` 화면은 직접 열지 않음)
- [x] README API 표와 관련 문서 갱신
- [x] task.md 체크리스트 모두 완료

## 메모
