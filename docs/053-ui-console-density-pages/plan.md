# PLAN: ui-console-density-pages

## 변경 파일
경로는 `console/` 기준이다.

- `src/types/`
  - `workspace.ts`: `WorkspaceDetailView`에 `logo`(목록과 같은 `WorkspaceLogo | null`)와 `failureShort`(실패가 아니면 null)를 더한다. `spec`은 `WorkspaceSpecText`(글자) 대신 새 타입 `WorkspaceSpecValues`(`cpu`·`memory`·`storage`가 기존 `SpecValue`)로 바꾼다. `WorkspaceSpecText`는 상세만 쓰므로 지운다.
  - `usage.ts`: 비중 값 `UsageShare`(`none` 합계 0원 / `zero` 0원 / `under` 1% 미만 / `percent` + 정수)를 더한다.
- `src/lib/`
  - `workspaceDetail.ts`: 위 값을 채운다. 로고는 `workspaceTable.ts`의 `logoOf`, 짧은 사유는 `workspaceStatus.ts`의 `failureShortLabel`, 사양 나누기는 `workspaceTable.ts`의 `specValueOf`(지금 모듈 안 함수라 export한다)를 쓴다.
  - `usageFormat.ts`: `amountShare({ amount, total })`. 금액 문자열을 1/100원 `BigInt`로 바꿔 `(200·a + t) ÷ (2·t)`(0.5 올림)로 정수 %를 낸다(052에서 지운 `amountCents`와 같은 변환을 이 함수 안에 둔다).
  - `workspaceToast.ts`: 복사 성공 토스트 분기(`copyUrl`·`copyToken`의 `successToast`)를 지우고, 같은 문장을 돌려주는 `copyAnnouncement(name, action)`을 둔다(문장은 lib에 둔다). 실패 토스트는 그대로다.
- `src/hooks/`
  - `useWorkspaceCopy.ts`: 성공 토스트를 없애고 `copied`(`{ url: boolean; token: boolean }`)와 `announcement`(숨긴 status 문장, 없으면 null)를 돌려준다. `copied`는 대상별 2초 타이머, `announcement`는 하나이고 마지막 성공에서 2초(새 성공이 이전 타이머를 지운다). 같은 문장도 비운 뒤 다음 틱에 채운다. 토큰을 다시 누르면 `copied.token`을 바로 끄고, 실패하면 그 대상의 `copied`와 그 대상 문장을 지운다. 언마운트에 타이머를 모두 지운다. 실패 토스트는 그대로다.
  - `useWorkspaceDetail.ts`: 위 두 값을 화면에 넘긴다.
- `src/components/`
  - `CopyField.tsx`(새로, `.module.css`): 라벨 · 값 칸 · 복사 버튼 하나. props는 라벨, 보이는 값(또는 가림), 버튼 이름, 켜짐, 복사됨, `onCopy`. 값이 잘리면 `Tooltip onlyWhenTruncated`. 접속 카드 안에서만 쓰지만 같은 칸이 둘이라 뽑는다.
  - `WorkspaceAccessPanel.tsx`: 쓰는 법 · `CopyField` 둘 · 경고, 숨긴 `role="status"`(늘 그림).
  - `WorkspaceOverview.tsx`: 로고, 사양 단위, 디스크 안내 같은 줄. 숫자 + 흐린 단위는 목록 `SpecCell`과 같은 모양이라 `SpecText` 컴포넌트(새로, `.module.css`)로 뽑아 목록 표와 함께 쓴다.
  - `WorkspaceTable.tsx`·`.module.css`: `SpecCell`·`.unit`을 지우고 `SpecText`를 쓴다(목록 화면 모양은 그대로).
  - `WorkspaceMonthUsage.tsx`: 머리 오른쪽 링크, 큰 숫자 두 칸.
  - `DetailCard.module.css`: 여백, 머리 줄(제목 + 링크), 큰 숫자.
  - `QuotaOverview.tsx`·`.module.css`: 머리 한 줄(제목 · 남은 양), 20px 숫자, 여백.
  - `UsageSummary.tsx`·`.module.css`: 따로 있는 카드에서 차트 카드 머리 줄로(제목은 숨긴 글자).
  - `UsageDailyChart.tsx`·`.module.css`: 높이 160, 막대 `--color-chart`, 카드 테두리는 바깥 카드로 옮긴다.
  - `UsageWorkspaceTable.tsx`: 공통 표(`Table.module.css`, 가로 스크롤 영역, 첫 열 고정), `<colgroup>`, 비중 칸.
  - `UsageTable.module.css`: 날짜별 표만 남는 규칙으로 줄인다.
- `src/pages/`
  - `WorkspaceDetailPage.tsx`·`.module.css`: 실패·자동 중지 띠, 카드 사이 간격, 접속 카드에 복사됨 값.
  - `UsagePage.tsx`·`.module.css`: 차트 카드(머리 + 차트 + 날짜별 값 보기)로 묶고, 사용량 없는 달은 그 안에 문장.
- `src/styles/`
  - `tokens.css`: `--color-chart`(대비 주석).
- 테스트: 위 파일 옆 `*.test.ts(x)`. `WorkspaceDetailPage.test.tsx`의 복사 성공 토스트 검사는 복사됨 + status 문장으로 바꾼다.

## 데이터 변경
- 저장소 형식: 없음.
- 참고한 DB 규칙 파일: 없음.

## 외부 의존성
- 없음. API·OpenAPI 스냅샷 그대로.

## 결정
| 문제 | 결정 | 버린 안 |
|---|---|---|
| 복사됨 상태를 어디에 두나 | `useWorkspaceCopy`(성공을 아는 곳). 타이머·언마운트 정리를 같은 hook이 한다 | 컴포넌트 지역 상태: 토큰 복사의 성공은 hook의 Promise 안에서만 안다 |
| 복사 결과 읽기 | 접속 카드 안에 늘 그려 둔 숨긴 `role="status"`에 문장을 채우고 2초 뒤 비운다. 같은 문장을 연달아 채우면 다시 읽히지 않으므로, 비운 뒤 다음 틱에 채운다(`InfoTip`과 같은 방식) | 토스트 영역의 status 재사용: 토스트를 띄우지 않으므로 그 영역이 비어 있다 |
| 값 칸 공통화 | `CopyField` 하나를 URL·토큰이 쓴다 | 접속 패널 안에 두 번 쓰기: 칸 모양·툴팁·버튼 상태가 두 벌이 된다 |
| 숫자 + 흐린 단위 | `SpecText`로 뽑아 목록·상세가 함께 쓴다 | 상세에 다시 쓰기: 단위 모양이 두 곳에서 갈린다 |
| 비중 계산 자리 | lib 순수 함수(`BigInt`). 화면은 결과 종류만 그린다 | `Number(amount)` 나누기: 금액 float 금지 규칙(018) |
| 사용량 표 모양 | 공통 `Table.module.css`로 옮긴다(행 44px, 가로 스크롤 영역, 첫 열 고정) | 자체 표 유지: 목록과 행 높이·스크롤 규칙이 갈린다 |

## 리스크 / 확인할 것
- 성공 토스트가 사라지면서 토스트 영역 status로 복사 결과를 읽던 흐름이 바뀐다. 화면 읽기 문장이 status로 나오는지 테스트와 브라우저(접근성 트리)로 확인한다.
- 사용량 표를 공통 표로 옮기면 360px에서 가로 스크롤이 생긴다(지금은 칸이 좁아져 들어간다). 페이지가 넘치지 않고 표 영역만 스크롤되는지 본다.
- 1440×900 사용량에서 표 머리까지 보이는지 실측한다(PRD 완료 기준).
