# PLAN: ui-workspace-idle-reason

## 변경 파일
경로는 `console/` 기준이다.

### `src/types/`
- `workspace.ts`
  - `StopReason = 'idle' | 'user'`. `Workspace.stopReason: StopReason | null`(`reason` 다음, SPEC "받는 값"). 상세 `WorkspaceDetail`은 교차 타입이라 따라온다.
  - `WorkspaceTableRow`·`WorkspaceDetailView`에 `idleStopped: boolean`(SPEC "표시 조건"을 lib가 정해 넘긴다).

### `src/data/`
- `workspaceRepository.ts`: `toWorkspace`에서 `requireNullableString(item.stop_reason)`으로 좁히고, `KNOWN_STOP_REASONS`에 있으면 그 값, 아니면 null. 목록·상세가 같은 함수를 쓰므로 둘 다 따라온다.

### `src/lib/`
- `workspaceStatus.ts`: `isIdleStopped(ws: Pick<Workspace, 'status' | 'desiredState' | 'stopReason'>): boolean` — `stopReason === 'idle'`이고 `toDisplayStatus`가 `stopped`·`stopping`. `failureTextOf` 옆에 둔다.
- `workspaceDetail.ts`: 상세 뷰에 `idleStopped: isIdleStopped(ws)`.

### `src/hooks/`
- `useWorkspaceTable.ts`: 행에 `idleStopped: isIdleStopped(ws)`.

### `src/components/`
- `WorkspaceTable.tsx`·`WorkspaceTable.module.css`: 이름 아래 줄에 `idleStopped`면 짧은 문구(SPEC "문구와 자리"). 클래스 `.idle`은 `.failure`와 같은 배치에 색만 `--color-text-sub`.
- 문구는 화면 쪽 상수로 둔다(`StatusBadge`의 `LABELS`처럼 표시 전용 글자). 두 화면의 문구가 달라 lib에 하나로 두지 않는다.

### `src/pages/`
- `WorkspaceDetailPage.tsx`·`WorkspaceDetailPage.module.css`: 실패 안내 자리에 `view.idleStopped`면 긴 문구. 클래스 `.idle`은 `.failure`와 같은 상자에 배경 `--color-bg-soft`, 테두리 `--color-line`, 글자 `--color-text-sub`.

### 테스트
- 기존 테스트의 `Workspace` 객체(약 15개 파일)에 `stopReason: null`을 더한다(필수 필드라 typecheck가 잡는다). 기대값은 바꾸지 않는다.
- `workspaceRepository.test.ts`: `idle`·`user`·null 그대로, 모르는 문자열 → null, 필드 없음·숫자 → `UNKNOWN_ERROR`. 응답은 `apiExamples`를 복사해 고친다.
- `workspaceStatus.test.ts`: `isIdleStopped`를 표시 상태별로(`stopped`·`stopping` + `idle` → true, `user`·null → false, `failed`·`deleting`·`unknown` + `idle` → false).
- `workspaceDetail.test.ts`: 뷰의 `idleStopped`.
- `WorkspaceTable.test.tsx`: `idleStopped` 행의 이름 칸(`rowheader`)에 문구가 함께 읽힘, false면 없음.
- `WorkspaceDetailPage.test.tsx`: 폴링 항목이 유휴 중지면 머리 아래 문구, `user`면 없음.
- `WorkspaceListPage.test.tsx`: 목록 응답에 유휴 중지 항목이 있으면 그 행의 이름 칸에 문구(hook이 행에 넣는 것까지 거친다. `useWorkspaceTable` 단독 테스트는 없다).
- `src/test/apiExamples.ts`: 목록 예시에 `stop_reason: 'idle'`(`desired_state`·`status` `stopped`) 항목 하나. 예시 개수에 기대는 테스트가 깨지면 테스트의 가정을 본다.

### 문서
- `docs/getting-started.md`: 화면 표의 목록·상세 설명에 "자동 중지 안내" 한 마디.
- `console/CLAUDE.md`: `workspaceStatus.ts` 줄에 `isIdleStopped`, `workspaceRepository.ts` 줄에 모르는 `stop_reason`은 null.
- `docs/026-ui-workspace-table/spec.md` "이름" 행, `docs/027-ui-workspace-detail/spec.md` "실패 안내" 행과 "`component-idle-stop` 뒤" 행(SPEC "다른 기능에 넘기는 규칙").
- `docs/roadmap.md`: 항목 [x], Tier 2 요약 줄, "다음" 줄.
- `docs/design-notes.md`: 35 항목에 "콘솔은 서버 값과 표시 상태를 함께 본다" 한 줄과 "한눈에 보기" 한 줄. 새 설계 고민은 없다.

## 데이터 변경
- 없음(`localStorage` 형식 변경 없음).
- 참고한 DB 규칙 파일: 없음

## 외부 의존성
- 없음. API 필드는 035에서 이미 계약(`openapi.json`)과 콘솔 예시(`apiExamples.ts`)에 있다.

## 리스크 / 확인할 것
- 브라우저 확인에는 유휴로 멈춘 workspace가 필요하다. 실제로 30분을 기다리지 않고, 로컬 k3d에서 CR에 desiredState `Stopped`와 annotation `k8slab.io/idle-stopped-generation`을 지금 generation으로 넣어 만든다(034 테스트와 같은 방법).
- E2E(`e2e/`)는 자동 중지를 기다릴 수 없어 더하지 않는다. 바뀌는 문구·라벨이 E2E가 찾는 것과 겹치지 않는지만 본다.
