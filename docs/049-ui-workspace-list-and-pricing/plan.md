# PLAN: ui-workspace-list-and-pricing

## 변경 파일
경로는 `console/` 기준이다.

| 레이어 | 파일 | 바뀌는 것 |
|---|---|---|
| lib | `src/lib/workspaceStatus.ts` | `quota_exceeded` 설명 문장(SPEC "한도 초과 사유 문구") |
| lib | `src/lib/pricing.ts`(새) | `pricingRowsView({ sizes, quota })`: 요금 표의 행(크기 이름·단계·CPU·메모리·디스크·시간당 요금·"지금 더 실행" 글자)과 표 아래 한 줄. 039의 `remainingCapacity`·`capacityBySize`와 문구 상수를 쓴다 |
| lib | `src/lib/workspaceTable.ts` | 크기 단계 계산을 `sizeLevel(size, sizes)`로 꺼내 요금 표와 함께 쓴다 |
| lib | `src/lib/workspaceCapacity.ts` | `capacityGuideView`와 그것만 쓰는 것(`WORKSPACE_LIMIT_REACHED_TEXT`·`WORKSPACE_NO_LIMIT_TEXT`·`CAPACITY_UNKNOWN_TEXT`·`CAPACITY_NOT_READY_TEXT`·`CapacityLine`·`CapacityPart`·`CapacityGuideView`, `summaryRunningParts` import)을 지운다. `remainingCapacity`·`capacityBySize`·`CAPACITY_FULL_TEXT`·`CAPACITY_NO_LIMIT_TEXT`는 남긴다 |
| lib | `src/lib/bubblePlacement.ts`(새) | `InfoTip`의 `placeBubble`을 옮긴다. `placeBubble({ anchor, bubble, viewport: { width, height } })`: 창 크기도 인자로 받는다(lib은 `window`를 읽지 않는다) |
| lib | `src/lib/workspaceSummary.ts` | 주석의 "실행 여유와 요금" 카드 언급 |
| lib | `src/lib/quota.ts` | 사이드바용 짧은 라벨은 화면이 정한다. `quotaCards`는 그대로 |
| hooks | `src/hooks/useWorkspacePolling.ts` | `nextRefresh: { at, delayMs } \| null`(`useState`). `scheduleNext`에서 넣고, `refresh` 시작·`clearTimer`(탭 숨김·언마운트)에서 null |
| hooks | `src/hooks/useWorkspaceTable.ts` | `guide` 제거. `nextRefresh`를 화면에 넘긴다 |
| hooks | `src/hooks/usePricing.ts`(새) | 요금 화면 상태(`loading`·`failed`·`ready`) + `retry`. 레이아웃 크기 목록(Context)이 null이 아니면 언제나 그것으로 `ready`(자체 상태보다 앞선다). null이면 `listWorkspaceSizes`를 부른다(취소, `useAuthFailure`). 쿼터는 `useQuotaContext` |
| components | `src/components/Tooltip.tsx`(새) + CSS | SPEC "툴팁 공통 규칙". 대상 요소를 감싸지 않고 render props로 대상에 이벤트 핸들러를 붙인다. 대상은 콜백 ref가 아니라 이벤트의 `currentTarget`으로 잡는다(이름 `Link`는 렌더마다 ref를 다시 합쳐 콜백 ref가 폴링마다 null을 받는다, `console/CLAUDE.md`). `onlyWhenTruncated` 옵션(열 때 대상의 `scrollWidth > clientWidth`). 한 번에 하나는 모듈 안 "지금 열린 툴팁 닫기" 함수 하나로 지킨다. 위치는 `lib/bubblePlacement.ts`. `:focus-visible` 판정은 작은 함수로 두어 테스트에서 바꾼다 |
| components | `src/components/InfoTip.tsx` + CSS | `trigger: 'icon' \| 'text'`(기본 `icon`). `text`면 버튼이 보이는 글자(점선 밑줄)를 갖고 `label`은 그대로 이름 |
| components | `src/components/SizeLevel.tsx`(새) | `WorkspaceTable`의 단계 막대를 꺼낸 것 |
| components | `src/components/WorkspaceTable.tsx` + CSS | `<colgroup>`, 열 정렬, 이름 말줄임 + `Tooltip`(말줄임 판정 요소는 이름 링크: `display: block`·`overflow: hidden`·`text-overflow: ellipsis`, 로고는 줄지 않음), 사유를 `InfoTip trigger="text"`로, 만든 시각 `Tooltip` + 숨긴 정확한 시각, `title` 제거. 동작 칸 가운데는 이 표의 CSS로만(`WorkspaceActions`의 `align` prop: `end` 기본, `center`) |
| components | `src/components/WorkspaceActions.tsx` + CSS | `align` prop |
| components | `src/components/Table.module.css` | 바꾸지 않는다(목록 표의 고정 열 말줄임은 `WorkspaceTable.module.css`에서 덮는다) |
| components | `src/components/RefreshIndicator.tsx`(새) + CSS | "{N}초마다 새로 고침" + 막대(`at` key CSS 애니메이션). 움직임 줄이기는 다른 컴포넌트처럼 CSS `@media (prefers-reduced-motion: reduce)`로 막대를 숨긴다(컴포넌트가 `matchMedia`를 읽지 않는다) |
| components | `src/components/WorkspaceFilterBar.tsx` | 오른쪽 끝 자리(`trailing` slot)에 새로 고침 표시 |
| components | `src/components/WorkspaceListNotice.tsx`(새) + CSS | 안내 띠 |
| components | `src/components/WorkspaceCapacityGuide.tsx`·CSS·테스트 | 지운다 |
| components | `src/components/PricingTable.tsx`(새), `PricingRules.tsx`(새) + CSS | 요금 표(공용 `Table.module.css`), 과금 방식 목록 |
| components | `src/components/AppSidebar.tsx` + CSS | "요금" 메뉴(아이콘), 요약 카드 세 줄(`quotaCards`, 짧은 라벨) |
| pages | `src/pages/WorkspaceListPage.tsx` | 안내 띠, 새로 고침 표시, 카드 제거 |
| pages | `src/pages/PricingPage.tsx`(새) | `usePricing` + 컴포넌트 조립. `PageHeader` |
| App | `src/App.tsx` | `/pricing` 라우트(레이아웃 안). 가벼워 `lazy`로 나누지 않는다 |
| e2e | `e2e/layout.spec.ts` | `FAILURE_TEXT`를 바뀐 한도 초과 문장으로(T1), 카드 제목 확인을 안내 띠로, 사유 버튼 이름, `/pricing`의 360px 넘침 검사 추가 |
| e2e | `e2e/support/layoutProbe.ts`, `layoutRules`(+ 테스트) | 칸 넘침 검사가 글자 `Range` 상자로 재므로 말줄임한 이름이 늘 "밖으로 나감"으로 잡힌다. 말줄임 요소(`text-overflow: ellipsis`이고 `overflow`가 보이지 않음)는 글자 대신 요소 상자로 잰다. 규칙 테스트에 그 경우를 더한다 |

## 데이터 변경
- 없음(저장소·`localStorage` 변경 없음).

## 외부 의존성
- 없음. API는 기존 `GET /workspace-sizes`·`GET /quota`·목록뿐이다.

## 설계 결정
- **툴팁을 새로 만든다**: `InfoTip`(누르면 열기, `role="status"`로 읽기)과 열림 조건·읽기 방식이 반대라 합치지 않는다. 위치 계산만 함께 쓴다.
- **`nextRefresh`는 reducer 밖 `useState`**: 목록 데이터 상태(`workspacePollingReducer`)와 예약 정보를 섞지 않는다. 예약은 응답 콜백 안에서 이미 정해지므로 같은 곳에서 함께 넣는다.
- **막대는 CSS 애니메이션**: 30초 동안 매 프레임 렌더하지 않는다. 테스트는 막대의 `style`(`animationDuration`)과 key 교체만 본다.
- **요금 화면은 레이아웃 크기 목록을 먼저 쓴다**: 대부분 이미 받아 둬서 요청이 없다. 실패는 레이아웃이 구분하지 않으므로 그때만 화면이 직접 부른다.

## 테스트
| 대상 | 보는 것 |
|---|---|
| `useWorkspacePolling.test.ts` | 응답 뒤 `nextRefresh`(`at`·`delayMs` 5000/30000), 요청 중 null, 탭 숨김 null, 실패 응답 뒤에도 예약 |
| `WorkspacePollingHandle` 가짜 객체(`useWorkspaceCopy.test.ts` 등) | 필수 필드 `nextRefresh: null`을 더한다(typecheck) |
| `bubblePlacement.test.ts`(새) | 아래·위 위치, 둘 다 모자라면 높이 묶기, 오른쪽 끝 맞춤, 왼쪽 여백 |
| `workspaceCapacity.test.ts` | `capacityGuideView` 테스트를 지우고 `remainingCapacity`·`capacityBySize` 테스트는 남긴다 |
| `pricing.test.ts`(새) | 행 글자, 쿼터 상태별 "지금 더 실행"과 표 아래 한 줄(불러오는 중·준비 중·실패·모두 0·한도 0), 빈 크기 목록 |
| `workspaceTable.test.ts` | `sizeLevel` |
| `Tooltip.test.tsx`(새) | 마우스·키보드 초점으로 열림, 마우스 클릭 초점(`focus-visible` 아님)에는 안 열림, 100ms 닫기 지연과 툴팁 위 머무름, Esc(닫기·전파 막기·다시 열림 조건), 스크롤 닫기, 하나만 열림, 잘리지 않으면 안 열림 |
| `InfoTip.test.tsx` | `text` 모양: 보이는 글자·이름, 열기 규칙은 기존 테스트 그대로 |
| `WorkspaceTable.test.tsx` | 사유 버튼 이름(붙이기·그대로), ⓘ 없음, 만든 시각의 숨긴 정확한 시각·탭 정지. 지금의 `title` 단언(106행)은 "`title` 없음"으로 뒤집는다 |
| `WorkspaceListPage.test.tsx`(T3) | 사유 버튼을 `'lab1 실패 사유'`로 찾는 단언(이름이 완전 일치라 깨진다)을 새 이름으로 |
| `RefreshIndicator.test.tsx`(새) | 글자, 막대의 애니메이션 시간과 key 교체, null이면 움직임 없음. 움직임 줄이기는 CSS라 T7 브라우저에서 본다 |
| `WorkspaceListPage.test.tsx` | 안내 띠(목록·빈 목록), 카드 없음, 조건 줄의 새로 고침 표시 |
| `PricingPage.test.tsx`(새) | 레이아웃 값으로 바로 표(요청 없음), 없으면 불러오기·실패·다시 시도(초점), 실패 뒤 레이아웃 값이 오면 표, 401, 과금 방식 링크 |
| `AppSidebar.test.tsx` | 세 줄과 짧은 라벨, 한도 도달 주의색, 쿼터 없음·목록 실패 조합, "요금" 메뉴 지금 화면 표시 |
| `workspaceStatus.test.ts` | 바뀐 문장 |
| e2e `layout.spec.ts` | 안내 띠, `/pricing` 360px 넘침 0 |

## 리스크 / 확인할 것
- jsdom은 레이아웃을 재지 않아 말줄임 판단(`scrollWidth`)과 열 폭 넘침을 테스트로 볼 수 없다. 단위 테스트는 값을 흉내 내고, 실제 넘침은 브라우저에서 가장 긴 값으로 잰다(360·1280px).
- `:focus-visible`은 jsdom에서 `matches`가 늘 false일 수 있다. 판정을 작은 함수로 두고 테스트에서 바꾼다.
- 사이드바 카드가 높아져 낮은 창(1280×600)에서 메뉴와 겹치는지 브라우저로 본다.
- 상세 화면의 `WorkspaceActions`가 오른쪽 맞춤 그대로인지 스크린샷으로 본다.
- jsdom으로 볼 수 없는 것은 T7 브라우저 확인에 둔다: 사유 버튼 누를 자리 24px, 정렬 머리 버튼의 가운데·오른쪽 맞춤, 움직임 줄이기에서 막대 없음.
- 안내 띠의 "요금 보기"가 갈 곳이 있도록 요금 화면(T4)을 목록 화면(T5)보다 먼저 한다.
