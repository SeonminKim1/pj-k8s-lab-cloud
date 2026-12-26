# SPEC: component-tenant-quota-double

PRD: `docs/051-component-tenant-quota-double/prd.md`.

# Component: Tenant operator 실행 한도 기본값
- **역할**: 유저 네임스페이스마다 만드는 실행 ResourceQuota의 기본값을 CPU 4, 메모리 8Gi로 올린다. 동작은 바꾸지 않는다.
- **실행 방식**: 그대로(`Tenant`마다 kopf daemon, `OPERATOR_RECONCILE_INTERVAL_S` 주기로 반복 반영).
- **트리거 조건**: 그대로. operator가 새 기본값으로 재시작되면 다음 반영부터 쓴다.
- **처리 흐름**:
  1. `operator_settings.py`의 `DEFAULT_QUOTA_CPU`를 `"4"`, `DEFAULT_QUOTA_MEMORY`를 `"8Gi"`로 바꾼다. 환경 변수(`TENANT_QUOTA_CPU`·`TENANT_QUOTA_MEMORY`)가 있으면 그 값이 먼저다(그대로).
  2. 반영은 지금처럼 server-side apply라, 이미 있는 유저의 ResourceQuota `hard`도 다음 반영에서 새 값으로 바뀐다.
  3. 실행 ResourceQuota의 네 값(`requests.cpu`·`limits.cpu`, `requests.memory`·`limits.memory`)이 모두 새 값이다(requests = limits, 028).
- **상태 변경(Side effect)**:
  - 유저 네임스페이스의 실행 ResourceQuota `hard`가 바뀐다. 개수 Quota·LimitRange(최대는 large 프리셋)·NetworkPolicy는 그대로다.
  - 한도 초과로 `Failed`(`quota_exceeded`)였던 workspace는 다음 재확인에서 회복할 수 있다(지금 규칙).
  - 노드 자리가 모자라면 Pod가 Pending으로 남고 workspace는 `Failed`(`unschedulable`)로 보인다(지금 규칙). 노드는 넘치지 않는다(requests = limits).
- **에러/재시도 처리**: 그대로.
- **의존 리소스**: `backend/src/core/operator_settings.py`, `docs/deploy.md` "자원 예산", `docs/getting-started.md` 환경 변수 표.

## 확인
- 단위: 기본 설정의 quota 값이 `"4"`·`"8Gi"`(`tests/test_operator_settings.py`).
- 로컬 k3d: 새 operator 배포 뒤 이미 있는 유저 네임스페이스의 `kubectl get resourcequota`가 4·8Gi로 바뀐 것, 콘솔 사이드바 한도가 4 vCPU·8 GiB로 보이는 것.

# Component: 체험 계정 개수 한도 (추가)
- **역할**: 체험 계정만 1개이던 개수 Quota(`count/workspaces.k8slab.io`)를 일반 유저와 같은 10으로 만든다. 체험 계정 예외(`MAX_WORKSPACES_TRIAL`, `max_workspaces_for`)를 지운다.
- **처리 흐름**: 지금처럼 `Tenant` 반영이 개수 Quota를 server-side apply하므로, 배포 뒤 다음 반영에서 체험 네임스페이스의 `user-workspace-count`가 10이 된다.
- **상태 변경**: 체험 계정도 workspace 10개, 실행 한도 CPU 4·메모리 8Gi. 방문자 모두가 같은 목록을 보고, 남이 만든 것을 지울 수 있다(자동 초기화 없음, 045 규칙 그대로).
- **화면**: 로그인 화면 안내 "방문자 모두가 workspace 1개를 함께 써요" → "방문자 모두가 한 계정을 함께 써요".
