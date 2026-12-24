# PLAN: ui-usage-layout

## 변경 파일
- `src/types/`, `src/errors/`, `src/data/`, `src/lib/`, `src/hooks/`: 없음. `useUsage`가 주는 값은 그대로다.
- `src/components/`:
  - `UsageSummary.tsx`: 제목 `h2` → `h3`(영역 이름·클래스 그대로).
  - `UsageWorkspaceTable.tsx`: 제목 `h2` → `h3`(영역 이름·클래스 그대로).
  - `UsageMonthNav.tsx`: 주석 두 곳(컴포넌트 설명의 "페이지 머리의 동작 자리", `month` prop의 "화면 제목 '사용량'")을 "월 사용량" 머리 기준으로. 코드는 그대로.
  - `QuotaOverview.module.css`: `.title` 글자 크기 `--text-lg` → `--text-xl`.
- `src/pages/`:
  - `UsagePage.tsx`: `PageHeader`의 `actions`를 뺀다. 쿼터 아래에 `section`(`aria-labelledby="usage-month-title"`)을 두고, 머리(`h2` "월 사용량" `tabIndex=-1` + `UsageMonthNav`)와 기존 본문(알림·불러오는 중·다시 시도·표시)을 그 안으로 옮긴다. "다시 시도"의 초점 ref를 `h1`에서 이 `h2`로 바꾼다(`PageHeader`의 `titleRef`는 더 넘기지 않는다).
  - `UsagePage.module.css`: `.month`(섹션), `.head`(`flex-wrap`, `space-between`, `align-items: center`. 쿼터 머리는 문장이라 `baseline`이지만 여기는 버튼 줄이다), `.title`(`--text-xl` 700, `:focus`·`:focus-visible`는 쿼터와 같게).
  - `UsagePage.test.tsx`: 기대값을 SPEC대로 고친다(아래 TASK).
- `e2e/`: 바꾸지 않는다. 연기 테스트는 영역 이름 "workspace별 합계"로만 찾고, 이름은 그대로다.

## 데이터 변경
- 없음

## 외부 의존성
- 없음

## 설계 선택
| 선택지 | 결정 | 이유 |
|---|---|---|
| 머리 모양을 공통 컴포넌트(`SectionHeader`)로 뽑아 쿼터와 함께 쓴다 | 하지 않음 | 쓰는 곳이 둘이고 CSS 15줄 정도다. 쿼터 영역은 제목 크기 한 줄만 고치고 마크업은 건드리지 않는다. 세 번째 영역이 생기면 뽑는다 |
| 월 사용량 영역을 새 컴포넌트(`UsageMonthSection`)로 둔다 | 하지 않음 | 상태별 조립은 page의 일이다(스택 레이어 규칙). 감싸는 `section` 하나라 page에 둔다 |
| `h3` 카드 제목을 작게 해 위계를 만든다 | 하지 않음 | 카드 제목 16px 굵게는 디자인 기준이다. 영역 제목을 20px로 올리는 쪽이 기준을 깨지 않는다 |
| 머리 `h2`에 달 이름을 넣는다("2026년 12월 사용량") | 하지 않음 | 달을 모를 때 제목이 비거나 바뀐다. 달 글자는 `UsageMonthNav`가 그리고 status로 읽어 준다(023 그대로) |

## 리스크 / 확인할 것
- 쿼터 영역 아래 여백(`--space-5`)과 월 합계 카드 위 간격이 머리 하나 늘어난 만큼 어색하지 않은지 360px·1280px 스크린샷으로 본다.
- 머리가 좁은 화면에서 줄바꿈될 때 달 제목과 버튼이 어긋나지 않는지(`UsageMonthNav`는 자체 `flex-wrap`).
