# PLAN: ui-console-copy-polish

SPEC: `docs/044-ui-console-copy-polish/spec.md`. 컴포넌트의 마크업·CSS·상수와 `lib/workspaceCapacity`의 글자 조각 모양만 바뀐다. hook·data·types 계층과 요청·상태는 그대로다.

## 변경 파일
| 레이어 | 파일 | 바뀌는 것 |
|---|---|---|
| `src/lib/` | `workspaceCapacity.ts` | `CapacityLine`의 `sizes.parts`를 `readonly CapacityPart[]`(`{ text: string; strong: boolean }`)로. `strong`은 개수가 1 이상이거나 제한 없음(`null`)일 때 참. 글자 만드는 규칙은 그대로 |
| `src/components/` | `WorkspaceCapacityGuide.tsx`·`.module.css` | 제목 "실행 여유와 요금". `Parts`가 문자열 또는 `CapacityPart`를 받아 `strong` 항목만 `<strong class="em">`. 규칙 상수를 조각 배열(`[앞, 강조, 뒤]`)로 바꿔 강조 낱말만 `<strong class="em">`. `.em`은 `--color-info-text` 굵게. 기존 `.strong`은 지운다 |
| | `WorkspaceCreateDialog.tsx`·`.module.css` | `BILLING_NOTE` 문자열을 `BILLING_NOTE_ITEMS`(세 줄)로. `.note` 상자 안에 `p.noteTitle` "요금 안내" + `ul` |
| | `QuotaOverview.tsx`·`.module.css` | 제목 "지금 실행 중인 자원", `.note` 문단과 CSS 삭제 |
| | `UsageMonthNav.tsx`·`.module.css` | 순서를 이전 달 → 달 제목 → 다음 달 → 새로 고침으로. 세 버튼을 `size="iconSm"` + `aria-label` + 안쪽 `svg`(16px, `stroke: currentColor`, `aria-hidden` 없음)로. 새 prop `loading: boolean`이면 새로 고침 `svg`에 `.spinning`(1초 회전, `prefers-reduced-motion: reduce`에서 없음). 아이콘 셋은 이 파일 안의 작은 함수(다른 곳에서 쓰지 않는다). `@keyframes`는 이 CSS 파일에 따로 둔다(CSS Modules라 `StatusBadge`의 것을 함께 쓰지 못한다) |
| `src/pages/` | `UsagePage.tsx`·`.module.css` | `UsageMonthNav`에 `loading={view.status === 'loading'}`. `.month`에 위 점선(`border-top: 1px dashed`)과 `padding-top: --space-5` |
| 테스트 | `workspaceCapacity.test.ts`, `WorkspaceCapacityGuide.test.tsx`, `WorkspaceListPage.test.tsx`(`describe('알아 두기 카드(039)')` 전체의 region 이름), `WorkspaceCreatePage.test.tsx`(세 줄 목록), `QuotaOverview.test.tsx`·`UsagePage.test.tsx`(제목, 보조 문장 없음), `UsageMonthNav.test.tsx`(37행 `/^이전 달다음 달새로 고침$/` → 달 제목만 보이는 글자, 버튼은 이름으로, `loading`일 때만 회전 표시) | 강조는 `strong` 요소의 글자로 본다(클래스가 아니라). `strong`으로 나뉜 규칙 문장은 `getByText` 대신 `toHaveTextContent`로 본다. 회전은 보이는 결과가 없어 `svg`의 `data-spinning` 속성으로 본다(내부 표시를 검사하지 않는다는 스택 규칙의 예외. 화면 확인으로 보완) |
| E2E | `e2e/layout.spec.ts` | 카드 제목 "실행 여유와 요금" |
| 문서 | `console/CLAUDE.md` | 고유 모듈 표의 카드 이름 |
| 주석 | `useQuotaContext.ts`, `useUsage.ts`, `useWorkspaceTable.ts`, `workspaceSummary.ts`, `WorkspaceListPage.tsx` | 옛 이름("알아 두기", "지금 쓰는 한도")을 새 이름으로 |

- 강조 요소는 `strong`이다. 뜻의 강조라 화면 읽기에 문장이 그대로 읽힌다(SPEC "강조 글자").
- 아이콘 버튼의 `svg`에 `aria-hidden`이 없으면 `UsagePage.test.tsx`의 차트 판정(`[aria-hidden="true"]`)이 그대로 맞는다(024).

## 데이터 변경
- 없음(저장소 형식·API 그대로).
- 참고한 DB 규칙 파일: 없음.

## 외부 의존성
- 없음.

## 리스크 / 확인할 것
- `CapacityPart`로 바꾸면 `Parts`의 `key`가 문자열이 아니게 된다. `text`를 `key`로 쓴다(크기 이름이 유일하다).
- 새로 고침이 도는 것은 jsdom에서 볼 수 없어 360·1280px 화면에서 달 이동·새로 고침으로 직접 본다.
- 360px에서 목록 카드, 만들기 대화상자, 사용량 화면의 가로 넘침을 스크린샷과 E2E 폭 검사로 본다.
