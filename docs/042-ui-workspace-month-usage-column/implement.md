# IMPLEMENT: ui-workspace-month-usage-column

## 진행 기록
| 작업 | 상태 | 확인 |
|---|---|---|
| T1 types·lib | 완료 | `SizeCellView`·`MonthUsageCellView` 타입, `amountCents`, `sizeCellOf`·`monthUsageCellOf`·`usageSortValue`. lib 테스트(막대 단계·목록 모름·없는 크기, 칸 네 경우, 정렬 값 1개·모름·0개·지운 같은 이름·2개 이상, 형식 아닌 금액 예외). `selectMonthUsage`는 `lib/monthUsageSelection.ts`로 옮겼다(아래). lint·format·typecheck·`npm test`(1465)·build 통과 |
| T2 레이아웃 사용량 hook | 완료 | `useMonthlyTotal` → `useLayoutMonthUsage`(응답 전체, 보낸 요청에서 5분 뒤 다시, 숨은 탭은 건너뛰고 보이면 5분 지났을 때 바로, 언마운트 때 요청·타이머 정리). `LayoutMonthUsageContext`를 레이아웃이 제공하고 상단바 합계는 `useConsoleLayout`이 응답에서 만든다. hook 테스트(가짜 `setTimeout`·Date, `visibilityState` 흉내) 5개를 더했고, 타이머 콜백의 보임 검사·복귀 때 5분 비교를 빼면 각각 실패함을 확인. 레이아웃 테스트: 본문이 Context로 같은 응답을 받고 요청은 하나. `npm test`(1470)·build 통과 |
| T3 정렬과 목록 행 | 완료 | 정렬 열 `price` → `usage`(처음 내림), `sortWorkspaces`는 `usages`를 받고 비교를 `<`·`>` 하나로(string·number·bigint), `priceSortValue` 제거. 행의 `size`(`sizeCellOf`)·`monthUsage`(`selectMonthUsage` → `monthUsageCellOf`), 열 머리 글자 `usageColumnLabel`(응답 달, 없으면 `useMinuteClock`의 UTC 달). 표는 두 칸을 글자로만 그린다(막대·두 줄 모양·ⓘ는 T4). 테스트: lib 정렬(문자열 비교면 틀리는 "100.00"·"9.00", 사용량 모름이면 최신순), 옛 `sort=price`·`-price`는 지움, `useWorkspaceFilter`, 표 행 픽스처·머리 글자, 목록 화면(Context 제공자, 0개 "0.00원 0분", 모름 "—"와 UTC 달 머리, 크기 목록 모름, 금액 정렬과 URL `-usage`). `npm test`(1474)·build 통과 |
| T4 표 그리기 | 완료 | `tokens.css` `--color-level`. 크기 칸은 단계 막대(장식 `aria-hidden`, 폭 4px, 높이 마지막 14px부터 앞으로 4px씩, 아래 맞춤) + 굵은 이름, 아래 줄 12px 사양. 사용 칸은 금액, 아래 줄 12px 시간·안내. `SortHeader`에 `extra` 자리를 더해 "{M}월 사용" 버튼 뒤에 ⓘ. 테스트: 막대 3개는 읽지 않고 칸 글자는 이름·사양만, 머리의 정렬 버튼·ⓘ 순서와 풍선 문장. 머리 이름은 jsdom이 ⓘ 이름을 빼고 계산해서, 단위 테스트 대신 Chrome 접근성 트리(CDP)로 "12월 사용 이번 달 사용 안내"를 확인했다. 개발 서버 + 가짜 API(사용 1개·0개·2개 이상)로 360px·1280px 가로 넘침 0, 콘솔 에러 없음. `npm test`(1476)·build 통과 |
| T5 확인과 문서 | 완료 | `deploy/install.sh local` 뒤 `npm run e2e` 2 passed. 로컬 k3d에서 새 계정에 workspace 둘을 만들어 하나는 1분쯤 뒤 중지하고 집계를 기다려, 목록 칸(1.71원·1분, 2.45원·1분)과 상단바(12월 사용 4.16원)가 사용량 화면 표와 같은 것을 확인했다(360px·1280px 가로 넘침 0, 콘솔 에러 없음). 확인 뒤 두 workspace를 지웠다. 문서: 024 색 표(`--color-level`), `docs/ui-design.md`, 025·026·040 SPEC, `console/CLAUDE.md`(레이아웃·`selectMonthUsage` 위치·`amountCents`·목록 hook), `docs/design-notes.md` 41, 로드맵 |

## spec과 달라진 점
- `selectMonthUsage`를 `lib/workspaceDetail.ts`에서 새 파일 `lib/monthUsageSelection.ts`로 옮겼다(테스트도). `workspaceDetail`이 이미 `workspaceTable`을 import해서, `workspaceTable`의 `usageSortValue`가 그것을 쓰면 순환 import가 된다. 동작은 같다. `console/CLAUDE.md` 표의 경로는 T5에서 고친다.
- 머리 이름 확인 방법: SPEC은 테스트로 고정한다고 했으나 jsdom(`dom-accessibility-api`)은 표 머리 안 버튼의 `aria-label`을 이름에 넣지 않아 브라우저와 다르다. 단위 테스트는 구조(정렬 버튼 → ⓘ)만 보고, 이름은 Chrome 접근성 트리로 확인했다.

## 완료 체크리스트
- [x] `npm run lint`·`npm run format` 통과
- [x] 레이어 규칙 준수(칸 글자·정렬 값은 lib, 요청·타이머는 hook, 그리기는 components)
- [x] 목록 화면을 직접 확인(360px·1280px, 개발 서버 + 가짜 API, 로컬 k3d 실제 사용량)
- [x] `npm run typecheck`·`npm test`(1476)·`npm run build` 통과
- [x] 빌드 결과 확인(로컬 k3d의 nginx 이미지), 브라우저 콘솔 에러 없음, web-design-guidelines 점검(막대 `aria-hidden`, 금액·시간 `tabular-nums`, ⓘ 이름, 각 줄 `nowrap`. 고칠 것 없음)
