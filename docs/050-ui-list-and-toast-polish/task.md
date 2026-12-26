# TASK: ui-list-and-toast-polish + component-tenant-quota-double

작업 하나가 커밋 하나다. T1은 `docs/051-component-tenant-quota-double/`의 일이다.

- [ ] **T1 실행 한도 2배(051)**: `backend/src/core/operator_settings.py` 기본값 `"4"`·`"8Gi"`, `tests/test_operator_settings.py` 기본값 테스트, `tests/k8s/test_operator_tenant.py` 기대값과 k8s 테스트 주석 둘, `docs/deploy.md` "자원 예산" 문장(한도가 노드보다 크다는 대가), `docs/getting-started.md` 환경 변수 표. 확인: `cd backend && uv run pytest`(k8s 통합 포함), ruff·mypy. 로컬 k3d에 operator를 다시 배포해 이미 있는 유저 ResourceQuota가 4·8Gi로 바뀌는지 본다
- [ ] **T2 토스트 제목·설명**: `types/toast.ts`, `lib/workspaceToast.ts`, `lib/toastText.ts`(새) + 테스트, hook 둘, `ToastRegion`(+`ToastIcon`) + CSS, 관련 테스트 모두. 확인 명령 다섯
- [ ] **T3 이름 열 폭·안내 띠**: 1280px 실측으로 이름 열 폭을 정하고 `WorkspaceTable` CSS, `WorkspaceListNotice` 목록 + 강조 + 테스트. 확인 명령 다섯
- [ ] **T4 브라우저 확인·문서**: 360px·1280px 스크린샷(토스트 다섯 종류, 목록, 안내 띠)과 시안 비교, 실패 토스트, e2e, 웹 디자인 가이드 점검. `implement.md`(050·051), 026·049 SPEC 한 줄씩, `console/CLAUDE.md`, `docs/design-notes.md` 항목 + "한눈에 보기", 로드맵 체크
