# IMPLEMENT: ui-workspace-table

## 진행 기록
- ▶ 1단계 (병렬, 하나씩) T1 시작 — 요금 칸·필터·동작 배치·토스트 목록·토스트 문구의 타입과 순수 함수
- ✔ T1 완료 — `types/workspace.ts`(`WorkspaceStatusFilter`, `PriceCell`, `RowActions`), `types/toast.ts`, `lib/workspaceTable.ts`(`priceCellOf`, `parseStatusFilter`, `normalizeQuery`, `matchesFilter`, `filterWorkspaces`, `isDefaultFilter`, `rowActions`), `lib/toastQueue.ts`, `lib/workspaceToast.ts` + 테스트 3파일. 확인 명령 통과(테스트 880개). 리뷰 반영: 넘칠 때 방금 붙인 토스트는 빼지 않게(실패 3개 + 성공 1개에서 성공이 바로 사라지던 경우), pending + 중지 요청이 중지 필터에 드는 시험 추가
- ▶ T4 시작 — `⋯` 메뉴(menu button 패턴, 화면 기준 위치)와 표 공통 CSS
- ✔ T4 완료 — `components/ActionMenu.tsx`·`.module.css` + 테스트 14개, `components/Table.module.css`, `Button`에 `iconSm` 크기. 확인 명령 통과(테스트 894개). 리뷰 반영: 표 칸의 `max-width`는 브라우저가 무시해 이름 열 폭을 칸의 `min-width`와 안쪽 감싸개(`.stickyContent`)의 `max-width`로 정함, 메뉴 버튼 크기는 `className`으로 덮지 않고 `Button`에 `iconSm`을 더함(고유 모듈 규칙), 아래 자리가 모자랄 때 위로 띄우는 시험 추가. `buttonRef`는 콜백 ref만 받는다(lint immutability 규칙)

- ▶ T6 시작 — 만들기 성공 토스트에 쓸 이름을 대화상자에서 목록 화면으로 넘긴다
- ✔ T6 완료 — `useWorkspaceCreate`·`WorkspaceCreatePage`의 `onCreated(name)`(서버에 보낸, 앞뒤 공백을 지운 값) + 시험 1개, `WorkspaceListPage.test.tsx` 한 줄. 확인 명령 통과(테스트 895개). 리뷰: 고칠 것 없음. 이름이 토스트까지 가는 단언은 T9에서 목록 화면 테스트에 넣는다

## spec과 달라진 점
- 다시 시도를 건너뛸 때의 안내에 workspace 이름을 넣었다("`{name}`의 상태가 바뀌어 …"). 토스트는 쌓이므로 모든 동작 토스트에 이름을 넣는다는 규칙에 맞췄다. spec 수정함
- 토스트가 넘칠 때 방금 붙인 것은 빼지 않는다. spec "쌓임" 수정함

## 완료 체크리스트
- [ ] `npm run lint`, `npm run format` 통과
- [ ] 레이어 규칙·에러 표현 준수
- [ ] spec의 정상·에러 케이스를 브라우저에서 확인(T10)
- [ ] `npm test` 통과(규칙마다 테스트)
- [ ] `npm run preview`, 360px·데스크톱, 브라우저 콘솔 에러·경고 없음
- [ ] `docs/getting-started.md` 화면 표 등 문서 갱신
- [ ] task.md 체크리스트 모두 완료

## 메모
- 이슈 트래커가 설정돼 있지 않아 이슈는 만들지 않는다.
