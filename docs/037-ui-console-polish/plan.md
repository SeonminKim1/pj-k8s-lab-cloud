# PLAN: ui-console-polish

SPEC: `docs/037-ui-console-polish/spec.md`. 화면 모양과 문구만 바꾼다. types·errors·data·lib는 바뀌지 않는다.

## 변경 파일
| 레이어 | 파일 | 바뀌는 것 |
|---|---|---|
| `src/hooks/` | `useConsoleLayout.ts` | 계정 메뉴의 "사용량 보기" 콜백 `showUsage`(`navigate('/usage')`, `push`)를 더해 돌려준다 |
| `src/components/` | `Button.tsx`·`Button.module.css` | 크기 `icon`(36px 정사각)을 더한다 |
| | `ActionMenu.tsx`·`ActionMenu.module.css` | 선택 props 셋을 더한다: `trigger`(버튼 안 내용, 기본 `⋯`), `buttonSize`(기본 `iconSm`), `header`(메뉴 상자 맨 위 글자), `describedBy`(버튼의 `aria-describedby`). 바깥 요소의 배치용 `className`도 받는다(상단바에서 줄어들지 않게 `flex-shrink: 0`). 위치를 잡는 상자를 `role="menu"` 바깥 상자로 옮기고, 그 안에 머리와 `menu`를 둔다. `menuRef`는 바깥 상자로 옮긴다(위치·높이 재기, 바깥 누르기, 메뉴 자신의 스크롤 무시, 항목 구성이 바뀔 때 초점 판정이 모두 이것을 쓴다. 머리를 눌러도 닫히지 않는다). `id`·`aria-labelledby`·`onKeyDown`은 `role="menu"`에 남긴다. 기존 호출(`WorkspaceActions`)은 그대로 동작한다 |
| | `AppTopBar.tsx`·`AppTopBar.module.css` | 금액 뒤에 계정 메뉴(`ActionMenu` + 사람 아이콘 SVG). props에 `user`·`onRetryUser`·`onShowUsage`·`onLogout`을 더한다. 이메일을 담은 숨긴 글자(`describedBy` 대상) |
| | `AppSidebar.tsx`·`AppSidebar.module.css` | 계정 줄과 그 props(`user`·`onRetryUser`·`onLogout`)를 뺀다 |
| | `SizeTag.tsx`·`SizeTag.module.css`(새 파일) | 크기 태그(SPEC "크기 태그"). 표와 상세 두 곳이 쓰므로 공통 컴포넌트로 둔다 |
| | `WorkspaceTable.tsx`, `WorkspaceOverview.tsx` | 크기 칸을 `SizeTag`로 |
| | `WorkspaceActions.tsx`·`WorkspaceActions.module.css` | 열기 글자 "JupyterLab 열기" + `aria-hidden` `↗`, 이름 "`{name}` JupyterLab 열기, 새 탭" |
| | `WorkspaceFilterBar.tsx`·`WorkspaceFilterBar.module.css` | select를 감싸는 상자 + 화살표 SVG(`pointer-events: none`), `appearance: none`, 오른쪽 여백, 최소 폭. 지금 `.select`의 `flex: 0 0 auto`는 감싼 상자로 옮긴다 |
| `src/pages/` | `ConsoleLayoutPage.tsx`·`ConsoleLayoutPage.module.css` | 계정 props를 사이드바 대신 상단바에 넘긴다. `.main`의 `margin: 0 auto` → 왼쪽 정렬, `max-width` 1040px → 1280px |
| 테스트 | `ActionMenu.test.tsx`(위치 테스트는 `role="menu"`가 아니라 바깥 상자의 높이를 흉내 내고 그 상자의 `style`을 보게 고친다. 나머지는 그대로 통과해야 한다), `AppTopBar.test.tsx`, `AppSidebar.test.tsx`, `ConsoleLayoutPage.test.tsx`, `WorkspaceActions.test.tsx`, `WorkspaceTable.test.tsx`, `WorkspaceListPage.test.tsx`, `WorkspaceDetailPage.test.tsx`, `SizeTag`는 표 테스트에서 | 계정 메뉴(상태별 머리·항목, 고르기, 키보드), 사이드바에 계정 없음, 열기 버튼 이름 |
| `e2e/` | `smoke.spec.ts` | 열기 버튼 이름 |

## 결정
| 결정 | 이유 | 버린 대안 |
|---|---|---|
| 계정 메뉴는 `ActionMenu`를 넓혀 쓴다 | 키보드·닫힘·위치 규칙을 이미 테스트로 지키고 있다. 메뉴가 둘이 되면 규칙이 갈라진다 | 계정 전용 메뉴 컴포넌트(같은 키보드 코드를 다시 쓴다) |
| 머리는 `role="menu"` 바깥, 같은 상자 안 | `menu` 안에는 `menuitem`·`group`·`separator`만 둔다(ARIA). 항목 이동 코드도 그대로다 | `role="presentation"` 글자를 `menu` 안에 두기(접근성 검사가 잡을 수 있다) |
| "사용량 보기"는 버튼 항목 + hook의 `navigate` | `ActionMenu` 항목은 버튼이고 고르면 `onSelect`만 부른다. components는 흐름을 갖지 않으므로 이동은 hook이 맡는다 | 링크(`<a role="menuitem">`) 항목 종류를 더하기(가운데 클릭은 되지만 항목 종류가 둘이 되고, 이 메뉴 하나만 쓴다) |
| 머리 글자의 설명은 상단바의 숨긴 글자 | `aria-describedby` 대상은 메뉴가 닫혀 있어도 있어야 한다 | 메뉴 머리를 대상으로(닫히면 사라져 설명이 비게 된다) |
| `SizeTag`는 새 공통 컴포넌트 | 두 화면이 쓴다(스택 규칙). 상태 배지(`StatusBadge`)와는 뜻이 달라 나눈다 | `StatusBadge`에 종류 더하기 |
| select 화살표는 감싼 상자의 SVG | 색은 변수로만 쓴다(`noHardcodedColors`). CSS `background-image` SVG에는 색 값을 직접 적어야 한다 | 배경 이미지 화살표 |

## 데이터 변경
- 없음(`localStorage` 키·형식 그대로).
- 참고한 DB 규칙 파일: 없음.

## 외부 의존성
- 없음. 아이콘은 SVG를 직접 둔다(`docs/ui-design.md` "하지 않을 것").

## 리스크 / 확인할 것
- **상태 필터가 잘리는 원인**: 기본 모양 때문이라고 보고 있다. 구현 전에 지금 화면을 브라우저(Chromium·WebKit)로 찍어 원인을 확인하고, 고친 뒤 다시 찍는다.
- **360px 상단바**: 메뉴 버튼·제품 이름·금액·36px 계정 버튼이 한 줄에 들어가는지 E2E `layout.spec.ts`의 가로 넘침 검사(360px·1280px)로 본다. 상단바를 더하지 않아도 페이지 넘침 검사에 걸린다.
- **ActionMenu 위치 상자 변경**: 위치 계산이 메뉴 높이를 쓰므로 머리가 더해진 상자 높이로 잰다. 표의 `⋯` 메뉴는 머리가 없어 높이가 같다.
- **계정 메뉴와 좁은 화면 사이드바**: 둘 다 Esc를 쓴다. `ActionMenu`가 Esc를 `stopPropagation`하고, 사이드바 Esc는 사이드바·메뉴 버튼 안의 초점에만 반응해 겹치지 않는다.
