# IMPLEMENT: domain-workspace-notebook

## 진행
- [x] T1 모델·설정·접속 값 규칙
- [x] T2 하위 리소스 래퍼
- [x] T3 권한
- [x] T4 렌더러 + operator 반영
- [x] T5 클러스터 테스트
- [x] T6 문서

## 확인
- T1: `uv run ruff check .`, `uv run pytest` 762개 통과. 독립 리뷰 고칠 것 없음(토큰 숨김을 `field(repr=False)`로 바꿈)
- TASK 단계 사전 실측(임시 네임스페이스 `nbspike`, 지움): `JUPYTER_TOKEN` secretKeyRef로 토큰 적용(맞으면 200, 없음·틀림 403), 시작 로그 `?token=...`·요청 로그 `[secret]`로 가림, Traefik 경유 커널 websocket 동작, 토큰 인증 요청은 Origin 검사를 건너뜀

- T2: 단위 테스트 782개. 독립 리뷰 반영: Secret 에러를 except 블록 밖에서 올려 원래 예외가 `__context__`에도 남지 않게 함, 토큰 키 상수를 `workspace_access`로 옮김. 리뷰어가 변이(`from None` → `from error`, 메시지 거르기 제거)로 테스트가 실패함을 확인
- T3: 클러스터 테스트 `test_rbac`·`test_operator_tenant` 40개 통과. 독립 리뷰 반영: "뚫린 operator도 시스템 Secret을 못 읽는다"는 틀린 주장을 고침(rolebindings create·bind가 네임스페이스를 가리지 않는다). ValidatingAdmissionPolicy는 spec "확인 필요"로
- T4 중 클러스터 테스트에서 찾은 버그: operator의 Secret 권한이 없는 네임스페이스(유저 네임스페이스가 아님, Tenant 충돌, 정리 중)에서 (1) 삭제 흐름의 Secret 소유 확인이 403으로 막혀 CR이 지워지지 않고 (2) Tenant 미준비 중지가 토큰 조회 403으로 막혔다. (1)은 Secret 403이면 기다리지 않고(GC가 지운다), (2)는 중지에 토큰을 쓰지 않게 고쳤다(spec "operator 동작" 수정)
- T4: 단위 테스트 797개, 기존 클러스터 테스트 `test_operator_workspace`·`test_workspace_api` 13개 통과(`status.url`·Secret·Ingress를 기대값에 더함). 독립 리뷰 반영: 중지 예외는 늘 토큰 없는 Deployment를 쓴다(앞 리소스 거절 + Stopped에서 반영마다 annotation이 바뀌던 낭비 제거), 삭제 흐름 Secret 403 예외를 `CLAUDE.md` "삭제"와 011 spec "삭제 흐름"에 적음. 리뷰어 변이 4개 중 3개를 테스트가 잡았고, 못 잡은 1개(중지 경로 skeleton 고정)는 테스트를 더함
- T5: 새 클러스터 테스트 `test_workspace_notebook.py` 3개(42초), 전체 `-m k8s` 90개 통과(272초). 토큰 200·403, Traefik 경유 websocket `kernel_info_reply`, 토큰 원문이 CR·Deployment·Pod·operator 로그·노트북 로그에 없음, 중지·시작 뒤 같은 토큰(새 Pod), Secret 삭제 뒤 새 토큰과 옛 토큰 거절을 operator가 만든 리소스로 확인. 삭제 뒤 Ingress·Secret 없음은 기존 삭제 테스트(`_children`에 두 kind)가 본다. 독립 리뷰 반영: 옛 토큰 403을 기다려 확인(엔드포인트 반영 지연의 502), 8080 매핑이 없는 옛 클러스터는 원인을 알리고 멈춤·README 안내, websocket 대기에 전체 마감
- T6: `backend/CLAUDE.md`, README 설정 세 값, roadmap(완료 표시, 이어지는 `api-workspace-access` 행 추가, 배포에 TLS·URL 설정 조건), overview `status.url`, 011 넘김 규칙 이행 표시, `docs/design-notes.md` 14장과 "한눈에 보기" 두 줄. 독립 리뷰 반영: 넘김 대상 이름을 `api-workspace-access`로 통일(prd·spec·plan), 목록의 URL 여부는 그 기능 SPEC으로 미룸, README 도메인 검증 조건
- 운영 메모: `install.sh`는 클러스터가 없을 때만 8080 포트를 단다. 이미 있는 클러스터는 다시 만들어야 한다

## 변경: 2026-12-18 클러스터 테스트 시간 단축(사용자 요청)
- 전체 `-m k8s` 87개가 270초 → 202초. `--durations`로 원인을 재고 셋을 고쳤다
  - `test_install_twice` 38초 → 4초: 두 번째 설치가 첫 설치의 Quota 확인용 네임스페이스 삭제를 기다렸다. 실행마다 다른 이름(라벨로 남은 것을 기다리지 않고 지움), 확인 간격 3초 → 1초
  - 주기 반영(20초)을 기다리던 두 시나리오(되돌림 32초, Quota 회복 32초)를 주기 3초 모듈(`test_operator_workspace_resync.py`)로 옮김 → 10초, 19초. 원래 모듈은 깨우기를 가려내려고 20초를 유지
  - 노트북 readinessProbe 5초/5초 → 1초/2초: Pod 시작부터 Ready까지 약 3초 단축(생성 테스트 12초 → 9초). 유저에게도 Running·과금 시작이 빨리 알려진다
- 남은 큰 몫은 쿠버네티스 자체 대기다(네임스페이스 삭제 25~40초, Pod 시작·종료). 모듈 병렬 실행은 하지 않았다: 모듈마다 띄우는 operator가 클러스터 전체를 watch해 다른 모듈의 CR에 finalizer를 붙인다

## 메모
- 설정 포트에 scheme 기본 포트(`https`+`443`)를 주면 URL에 `:443`이 붙는다. 기본 포트면 비운다(배포 문서에 적는다, T6)
