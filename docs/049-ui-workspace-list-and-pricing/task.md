# TASK: ui-workspace-list-and-pricing

## 실행 흐름
1. (순차) T1
2. (순차) T2
3. (순차) T3
4. (순차) T4
5. (순차) T5
6. (순차) T6
7. (순차) T7

## 작업
- [ ] T1 [ui-workspace-list-and-pricing] lib과 폴링 hook: `workspaceStatus` 한도 초과 문장(+ e2e `FAILURE_TEXT`), `pricing.ts`(새), `sizeLevel`, `bubblePlacement.ts`(새, `InfoTip`이 쓰게), `useWorkspacePolling`의 `nextRefresh`(+ 가짜 handle의 `nextRefresh: null`) + 테스트 — 선행: 없음
- [ ] T2 [ui-workspace-list-and-pricing] 공통 컴포넌트: `Tooltip`(새), `InfoTip`의 `text` 모양, `SizeLevel`(새), `RefreshIndicator`(새) + 컴포넌트 테스트 — 선행: T1
- [ ] T3 [ui-workspace-list-and-pricing] 목록 표: `<colgroup>`·열 정렬, 이름 말줄임 + 툴팁, 사유 글자 버튼, 만든 시각 툴팁, `WorkspaceActions` `align` + `WorkspaceTable`·`WorkspaceListPage`(사유 버튼 이름) 테스트, e2e 사유 버튼 이름과 말줄임 넘침 검사(`layoutProbe`·`layoutRules`) — 선행: T2
- [ ] T4 [ui-workspace-list-and-pricing] 요금 화면: `usePricing`, `PricingTable`·`PricingRules`, `PricingPage`, `/pricing` 라우트, 사이드바 "요금" 메뉴 + 테스트, e2e `/pricing` 넘침 — 선행: T2
- [ ] T5 [ui-workspace-list-and-pricing] 목록 화면: 안내 띠(새), 조건 줄의 새로 고침 표시, "실행 여유와 요금" 카드와 `capacityGuideView`(+ 그 lib 테스트) 삭제 + 화면 테스트, e2e 카드 확인 → 안내 띠 — 선행: T3, T4
- [ ] T6 [ui-workspace-list-and-pricing] 사이드바 실행 현황 세 줄 + 테스트 — 선행: 없음
- [ ] T7 [ui-workspace-list-and-pricing] 확인과 문서: 로컬 k3d 브라우저(360·1280px, 가장 긴 이름·값의 열 넘침, 사유 버튼 24px, 정렬 머리 맞춤, 움직임 줄이기에서 막대 없음, 1280×600 사이드바, 상세 동작 오른쪽 맞춤), `npm run e2e`, `docs/ui-design.md`·`docs/getting-started.md`·`console/CLAUDE.md`·026·038·039·041·043 spec 머리, 로드맵, `docs/design-notes.md` — 선행: T5, T6

- 돈·권한·동시성·외부 쓰기가 없어 작업 리뷰는 하지 않는다. 문서 리뷰는 TASK 뒤에 한 번 했다.
