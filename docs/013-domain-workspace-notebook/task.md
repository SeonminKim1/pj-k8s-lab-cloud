# TASK: domain-workspace-notebook

경로는 `backend/` 기준이다. API·에러 항목은 바뀌지 않는다. 작업마다 커밋 하나다.

## 실행 흐름
1. (순차) T1
2. (병렬) T2, T3
3. (순차) T4
4. (순차) T5
5. (순차) T6

## 작업
- [x] T1 [domain-workspace-notebook] 모델·설정·접속 값 규칙: `WorkspaceStatus.url`·CRD `status.url`, `k8s_names.is_dns_name`, `operator_settings` 세 값, 새 `workspace_access.py`와 단위 테스트(`test_workspace_access`·`test_operator_settings`·`test_crd_schema`·`test_workspace_models`). 기능 문서(prd~task)와 루트 `CLAUDE.md` 규칙 변경(노트북 토큰·URL 호스트·operator Secret 권한)도 이 커밋에 넣는다 — 선행: 없음
- [x] T2 [domain-workspace-notebook] 하위 리소스 래퍼: `k8s_service`의 kind 표(Secret·Ingress), `get_secret_token`, Secret 에러 메시지 감춤(`from None`), `test_k8s_service` — 선행: T1
- [x] T3 [domain-workspace-notebook] 권한: `tenant_manifests` 새 RoleBinding과 테스트, `deploy/rbac/operator.yaml`(Ingress, 새 ClusterRole, bind), 클러스터 테스트(`test_rbac`: 유저 네임스페이스 허용·`kube-system` 거절·Ingress·bind, `test_operator_tenant`: RoleBinding 있음), `docs/009` spec·implement 변경 기록 — 선행: 없음
- [x] T4 [domain-workspace-notebook] 렌더러 + operator 반영: `build_manifests(workspace, access=...)`(Secret·Ingress·env·annotation, 빈 토큰 계약), `workspace_reconcile_service`(토큰 결정, `status.url`, cleanup 빈 토큰), `test_workspace_templates`·`test_workspace_reconcile_service`(`FakeK8s`). 커밋 전에 기존 클러스터 테스트(`test_operator_workspace`·`test_workspace_api`)를 돌려 깨지지 않음을 본다 — 선행: T2, T3
- [x] T5 [domain-workspace-notebook] 클러스터 테스트 `tests/k8s/test_workspace_notebook.py`(Traefik 경유 토큰 200·거절, websocket, 토큰 원문 없음, 중지·시작 같은 토큰, Secret 삭제 후 새 토큰, 삭제 후 Ingress·Secret 없음), 기존 `test_delete_removes_children_first`의 kind 목록에 Secret·Ingress 추가, `install.sh` 8080 포트, `pyproject.toml` dev 그룹에 `websocket-client` 명시, 기존 클러스터 테스트 전체 — 선행: T4
- [x] T6 [domain-workspace-notebook] 문서: `backend/CLAUDE.md`, README(설정), `docs/roadmap.md`, `docs/overview.md`(`status.url`), `docs/011` 넘김 규칙 이행 표시, `docs/design-notes.md`와 "한눈에 보기" — 선행: T5

- 렌더러와 반영을 한 작업(T4)에 둔다. 렌더러만 먼저 바꾸면 그 커밋의 operator가 토큰 없이(빈 토큰) 노트북을 띄운다.
- T2·T3은 서로 독립이라 병렬이다. T4의 Secret 조회는 T3의 권한이 있어야 클러스터에서 돈다.
- JupyterLab 동작(토큰 env, 로그 가림, Traefik 경유 websocket)은 TASK 단계에서 임시 네임스페이스로 미리 실측했다(spec "의존 리소스"). T5는 이것을 operator가 만든 리소스로 다시 확인한다.
- T5가 하루를 넘기면 websocket 확인을 별도 작업으로 뗀다.
- 이슈 트래커는 쓰지 않는다.
