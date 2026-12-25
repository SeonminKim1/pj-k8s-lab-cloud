# PLAN: ui-console-frame-polish

SPEC: `docs/043-ui-console-frame-polish/spec.md`. 컴포넌트 셋의 마크업·CSS만 바뀐다. hook·lib·types·data 계층과 레이아웃의 상태(쿼터·목록·사용량)는 그대로다.

## 변경 파일
| 레이어 | 파일 | 바뀌는 것 |
|---|---|---|
| `src/components/` | `AppTopBar.tsx`·`.module.css` | 브랜드 `p`(`flex: 1`)는 그대로 두고 그 안의 로고·이름을 `Link to="/"`(react-router, `inline-flex`, `min-width`·`min-height: 44px`)로 감싼다(링크가 빈 칸까지 늘어나지 않게). 금액은 값이 있을 때만 두 줄 상자(`span` 라벨 + `strong` 금액, `display: flex; flex-direction: column`)와 왼쪽 세로선. 값이 없으면 상자 없이 빈 자리(`flex` 균형용 빈 요소는 두지 않는다. 브랜드가 `flex: 1`이라 계정 버튼은 그대로 오른쪽 끝) |
| | `AppSidebar.tsx`·`.module.css` | 요약 패널 순서를 제목 → 개수 줄 → 실행 줄(+다시 시도)로. `QuotaLine`을 라벨 "Workspace" + 숫자 + "/ {limit}" 한 줄 + `QuotaBar`로, 쿼터 없을 때 줄도 라벨 + 큰 숫자로(같은 `CountLine` 하나에 `limit: number \| null`). "사용량 보기" 링크와 `.usageLink` 삭제. 카드 배경·그림자, 사이드바 배경 `--color-bg-soft`, 메뉴 마우스 올림 `--color-bg-muted`. 주의색은 숫자와 "/ 한도"만 |
| | `AuthLayout.tsx` | `SERVICE_INTRO` 문자열을 두 문장 + `<br />`로 |
| 테스트 | `AppTopBar.test.tsx`, `AppSidebar.test.tsx`, `AuthLayout.test.tsx`, `pages/ConsoleLayoutPage.test.tsx` | 링크 이름·주소, 개수 줄 글자("3 / 10 Workspace"·"Workspace N개" → "Workspace 3 / 10"·"Workspace 3"), "사용량 보기" 링크 없음(`AppSidebar.test.tsx` 66·137줄, `ConsoleLayoutPage.test.tsx` 410줄 "메뉴로 이동하면 닫힌다"는 메뉴 "사용량"으로), 새 문구 |

- 화면 읽기 글자: 개수 줄은 `p` 하나에 "Workspace 3 / 10"으로 공백을 넣어 읽히게 한다(라벨과 숫자를 `justify-content: space-between`의 두 `span`으로 두고 사이에 `{' '}`).
- 금액 상자도 라벨과 금액 사이에 `{' '}`를 남겨 "12월 사용 1,234.50원"으로 읽히게 한다(지금 테스트 그대로 통과).

## 데이터 변경
- 없음(저장소 형식·API 그대로).
- 참고한 DB 규칙 파일: 없음.

## 외부 의존성
- 없음.

## 리스크 / 확인할 것
- 브랜드 링크가 상세·사용량에서 목록으로 가고, 좁은 화면에서 펼친 사이드바가 닫히는지(레이아웃의 경로 이동 닫기 규칙) `ConsoleLayoutPage.test.tsx`에 하나 더한다.
- 사이드바 카드가 흰 배경 위 흰 카드라 테두리·그림자로만 구분된다. 1280px·360px 스크린샷으로 확인한다.
- 로그인 화면 360×640에서 첫 입력칸 아래 끝 기준(033)을 스크린샷으로 확인한다.
