# IMPLEMENT: component-operator-tenant

## 진행 기록
- ✔ T1 모델·설정과 kopf 의존성: `Tenant.uid`·`deleting`, `TenantReason`, 라벨·네임스페이스 이름 검사, `OperatorSettings`. 수량은 쿠버네티스 문법을 정규식으로 먼저 맞춘다(리뷰: `parse_quantity`가 `NaN`·`inf`·공백을 받음)
- ✔ T2 매니페스트: 다섯 리소스. managed-by 라벨 값을 `k8slab-operator`로 통일(workspace 템플릿의 `k8s-lab-operator`도)
- ✔ T3 `K8sService`·`patch_status`: typed API로 server-side apply, 에러를 일시적·거절로 변환. k3d 실측
- ✔ T4 `TenantService.reconcile`: 상태 표·에러 표의 줄마다 테스트. k3d에서 Ready·`namespace_conflict` 확인
- ✔ T5 operator 엔트리포인트·daemon·`operator.yaml`: 타이머 대신 daemon(아래). 로컬 실측(생성 0.23초 뒤 Ready, 반영 중 삭제 0.15초)
- ✔ T6 operator 클러스터 테스트: operator 서비스 계정 토큰으로 하위 프로세스 실행, 로그의 권한 거절 검사. `bind` 권한을 빼면 실패함을 확인
- ✔ T7 권한 클러스터 테스트: API 계정 Secret `get`만(RoleBinding 있는 네임스페이스), operator 계정 거절과 허용 대조군
- ✔ T8 NetworkPolicy 클러스터 테스트: 출처 7개. OR로 망가뜨린 정책을 잡는지 변이로 확인
- ✔ T9 문서 갱신: README(operator 실행·환경 변수), `CLAUDE.md` 두 곳, 로드맵, 설계 기록 7절·"한눈에 보기"

## spec과 달라진 점
- **트리거**: 타이머 + `TemporaryError` → 객체별 daemon(사용자 확인). kopf가 `TemporaryError`를 항상 에러 로그로 남겨 정상 `Pending`까지 에러가 된다. spec "트리거 조건"·PLAN·TASK·PRD·루트 `CLAUDE.md` "operator 패턴"을 고쳤다
- **daemon 종료 대기**: kopf `instant_exit_timeout`을 요청 타임아웃 × 10으로 둔다(기본값이면 반영 중 삭제 때 finalizer가 60초 남는다). spec "트리거 조건"에 추가
- **예상 밖 예외의 로그 수준**: 경고가 아니라 스택 포함 에러. spec "에러/재시도 처리"에 줄을 나눴다
- **annotations**: daemon만 있어 kopf가 진행 상태 annotations를 쓰지 않는다. spec "상태 변경"·"확인한 동작"을 실측대로 고쳤다
- **경합 하나를 받아들임**: 1단계 조회 직후 누가 같은 이름의 네임스페이스를 만들면 apply가 ownerReferences를 덧붙인다. spec "처리 흐름"에 기록
- **OR 설명 정정**: `namespaceSelector` 없는 `podSelector`는 정책의 네임스페이스만 본다. spec "유저 네임스페이스 리소스" 문장을 고쳤다
- **같은 이름의 옛 `Tenant` 소유 네임스페이스**: `namespace_conflict`가 아니라 `Pending`(코드 리뷰). spec "처리 흐름" 1단계와 상태 표를 고쳤다
- **넘기는 규칙 추가**: 배포 때 operator Deployment selector에 라벨을 하나 더 넣는다(테스트 Pod와 겹치지 않게)

## 완료 체크리스트
- [x] `uv run ruff check .`, `uv run ruff format .` 통과
- [x] 레이어 규칙: 판단은 kopf와 무관한 `services/`, kopf는 `src/operators/`(`backend/CLAUDE.md`에 새 층으로 기록), 조립은 `dependencies.py`
- [x] spec의 정상·에러 케이스를 실제로 확인: 로컬 operator 실행(관리자), 클러스터 테스트(operator 서비스 계정), 권한을 뺀 실행
- [x] `uv run pytest` 564 passed, `uv run pytest -m k8s` 61 passed
- [x] 스택의 추가 완료 항목(`/redoc` example): HTTP API 변경 없음, 해당 없음
- [x] README: operator 실행 명령·환경 변수·클러스터 테스트 범위. `backend/CLAUDE.md`, 루트 `CLAUDE.md`, `docs/roadmap.md`, `docs/design-notes.md` 갱신
- [x] task.md 체크리스트 모두 완료

## 메모
- operator는 아직 로컬 실행만 한다. 클러스터 안 Deployment는 배포 기능에서 만든다(spec "다른 기능에 넘기는 규칙")
- 로컬 operator를 멈추면 그동안 반영한 `Tenant`(로컬 가입으로 생긴 `u*` 포함)에 kopf finalizer가 남아 삭제가 멈춘다

## 변경: 2026-12-18 개수 Quota 분리(fix/workspace-quota-overshoot)
- 증상 재현: `tests/k8s/test_workspace_api.py` 모듈 실행에서 `test_limit_counts_deleting`이 11번째 생성을 통과시켰다(4번 중 1번, 6번 중 1번 등). 단독 실행은 5번 모두 통과. Quota·Workspace 이벤트 기록(10번 모듈 실행): Quota 갱신 437번 중 20번이 실제 개수보다 작은 used였다(40개 네임스페이스 중 7개)
- 개수 한도가 가끔 뚫리던 원인: 실행 Quota와 한 객체에 있던 `count/workspaces`가 PVC·Pod 삭제 때 낡은 캐시로 다시 세어져 낮아졌다. k3d 실험(workspace 150개 생성 중 PVC 생성·삭제 반복): 합친 Quota는 6번 중 4번 낮아짐(27~106회), 나눈 Quota는 6번 모두 0회. workspace 생성·삭제를 반복하면 나눠도 3번 중 2번 낮아졌다(3·6회, 남는 경합)
- `user-workspace-count` Quota를 더하고 `user-quota`에서 개수 키를 뺐다. Ready 판정은 개수 Quota를 본다. 옛 Quota의 개수 키가 다음 반영에서 빠짐을 클러스터 테스트(`test_legacy_count_key_removed`)로 확인
- 회귀 테스트 `tests/k8s/test_workspace_count_quota.py`(실제 매니페스트, PVC 삭제 반복): 다시 합치는 변이에서 150개는 4번 중 1번만 실패해 600개로 늘렸다. 600개는 변이 5번 모두 실패, 지금 구성 5번 모두 통과. 확률적 테스트다
- 고친 뒤 `test_workspace_api.py` 모듈 반복(앞 실행의 네임스페이스 정리를 기다림): 정규식 수정 뒤 20번 중 실패 0번, 정리 단계 에러 1번(내용 못 잡음). 한도 초과 생성 통과는 0번. `-m k8s` 전체 81개 통과(280초)
- 함께 고친 테스트 도구 버그: `tests/k8s/conftest.py`의 권한 거절 정규식 `\b403\b`가 로그 시각의 밀리초(`,403`)에 걸려 거절 없이도 실패했다. `(403)`만 보게 바꿨다
- 코드 리뷰 반영: 회귀 테스트가 PVC를 만들기 전에 실행 Quota도 세기 시작했는지 기다린다(아니면 PVC 생성이 `status unknown for quota`로 거절돼 개수와 상관없이 실패할 수 있다)

## 변경: 2026-12-18 operator Secret RoleBinding(domain-workspace-notebook T3)
- 유저 네임스페이스 리소스에 RoleBinding `k8slab-operator-secret-manager`(operator 서비스 계정 → 같은 이름 ClusterRole, Secret get·create·patch·delete)를 더했다. 리소스는 여섯이다. operator에게 클러스터 전체 Secret 권한을 주지 않으려는 것이다(시스템 Secret을 읽지 못하게)
- operator ClusterRole에 이 ClusterRole의 `bind`와 Ingress 권한을 더했다
- 확인: `test_rbac`(유저 네임스페이스에서 Secret get·create·patch·delete 허용, list·watch와 `kube-system` 거절, Ingress 허용, bind 대조군), `test_operator_tenant`(Ready 때 RoleBinding 있음). 두 모듈 40개 통과 3번 중 첫 실행에서 `test_namespace_deleted_recovers`가 네임스페이스 삭제 90초 상한에 한 번 걸렸다(단독 3번·모듈 2번 다시 통과, 이 변경과 무관한 삭제 지연으로 본다)
