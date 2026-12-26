# PLAN: ui-list-and-toast-polish

## 변경 파일
경로는 `console/` 기준이다.

| 레이어 | 파일 | 바뀌는 것 |
|---|---|---|
| types | `src/types/toast.ts` | `ToastInput`의 `message`를 `title: string` + `detail: string \| null`로 바꾼다 |
| lib | `src/lib/workspaceToast.ts` | `WorkspaceToastContent`도 `title`·`detail`. 문구는 SPEC 표대로 나눈다 |
| lib | `src/lib/toastText.ts`(새) | `toastSpeech({ title, detail })`: 화면 읽기 문장 `{제목}. {설명}` / `{제목}.` |
| hooks | `src/hooks/useWorkspaceList.ts`·`src/hooks/useWorkspaceCopy.ts` | `show`에 `title`·`detail`을 넘긴다 |
| components | `src/components/ToastRegion.tsx`·`.module.css` | 아이콘·제목·설명·아래 다음 동작·✕(`Button` ghost `iconSm`, 글자 "×", `aria-label="알림 닫기"`, DOM 마지막·grid로 오른쪽 위). announcer는 `toastSpeech`. 왼쪽 색 테두리와 "알림"·"실패" 글자 삭제. `keep-all` + `overflow-wrap: anywhere` |
| components | `src/components/ToastIcon.tsx`(새) | 종류 아이콘(20px 원 + "i"·"!" SVG, `aria-hidden`). 색은 토큰 |
| components | `src/components/WorkspaceTable.tsx`·`.module.css` | 이름 `<col>`에 `colName` 128px, 표 `min-width` 824px 하나(768px 미디어 쿼리 삭제) |
| components | `src/components/WorkspaceListNotice.tsx`·`.module.css` | `<div>` 안 `<ul>` 세 항목(`<strong>`) + 링크. 넓은 화면은 링크 오른쪽 위, 좁은 화면은 아래 |
| test | `ToastRegion.test.tsx`, `workspaceToast.test.ts`, `toastText.test.ts`(새), `useToasts.test.ts`, `toastQueue.test.ts`, `useWorkspaceList.test.ts`, `useWorkspaceCopy.test.ts`, `useConsoleLayout.test.ts`, `ConsoleLayoutPage.test.tsx`, `WorkspaceListPage.test.tsx`, `WorkspaceDetailPage.test.tsx`, `WorkspaceListNotice.test.tsx` | `message` → `title`·`detail`, 닫기 버튼 찾기(이름 "알림 닫기"는 그대로), 안내 띠 목록·강조 |

## 설계 결정
- **문구는 제목과 설명 두 필드로 둔다.** 한 문장을 화면에서 첫 마침표로 자르는 안은 이름에 "."이 없어도 에러 문구 안 마침표에 기대게 되어 버렸다. 문구를 만드는 lib가 처음부터 나눈다.
- **화면 읽기는 지금 한 문장과 같은 글자.** `toastSpeech`가 제목 뒤에 마침표를 붙여 잇는다. 기존 announcer 테스트의 기대 문장을 그대로 쓸 수 있다. 보이는 영역의 글자를 한 문장으로 비교하던 테스트(`WorkspaceDetailPage.test.tsx` 등)는 제목·설명을 따로 본다.
- **✕는 모달 닫기와 같은 `Button` ghost `iconSm`(30px)과 글자 "×".** 새 크기·SVG를 만들지 않는다(024: Button 안에 `aria-hidden` 요소 금지). 시안의 32px 칸과 2px 다르다.
- **키보드 순서는 다음 동작 → 닫기 그대로.** ✕는 DOM 마지막에 두고 grid 자리로만 오른쪽 위에 놓는다(`ToastRegion.test.tsx`의 순서 기대 유지).
- **아이콘은 장식.** 종류는 제목 문장("…실패했어요")으로도 알 수 있다. `aria-hidden`.
- **이름 열은 고정 폭 + 비율 분배.** `table-layout: fixed`에서 모든 열에 폭이 있으면 남는 폭을 열 폭 비율로 나눈다. 이름 열만 `max-width`를 주는 안은 표 칸에서 듣지 않는다.
- **안내 띠는 `<ul>`.** 049의 `.part`·"·" 처리(줄 앞에 점이 매달리지 않게)는 필요 없어져 지운다.

## 확인
- `npm run lint`·`format`·`typecheck`·`test`·`build`.
- 브라우저(로컬 k3d + dev 서버): 시작·중지·삭제·실패(port-forward 끊기)·복사 토스트를 360px·1280px로 찍고 시안과 나란히 본다. 목록 1280px에서 이름 열 폭 실측, 360px 가로 넘침 없음.
- `npm run e2e` 통과.
