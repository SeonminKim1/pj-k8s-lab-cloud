# IMPLEMENT: ui-workspace-capacity-guide

## 진행 기록
| 작업 | 상태 | 확인 |
|---|---|---|
| T1 실행 여유 계산·카드 글자 | 완료 | `workspaceCapacity` 테스트(SPEC 예 3·1·0, 0에서 자르기, 한도 0, 제한 없음, 모두 0개, 빈 크기 목록, 쿼터 상태 × 크기 유무, 요약 줄). 사이드바 글자를 `summaryRunningParts`로 옮겨 `AppSidebar` 테스트 그대로 통과. lint·format·typecheck·`npm test`(1355) 통과 |
| T2 카드와 목록 화면 | 완료 | 컴포넌트 테스트 3, 목록 화면 테스트 7(빈 목록·필터 결과 없음에도, 불러오는 중·실패에는 없음, 쿼터·크기 모름, 모두 0개). lint·format·typecheck·`npm test`(1365)·build 통과. 로컬 k3d 앱 API에 붙인 dev 서버(Chromium)에서 small 하나를 실제로 만들어 "small 3개 · medium 1개 · large 0개"와 사이드바와 같은 요약 확인, 1280·360px 페이지 가로 넘침 0. 콘솔 에러는 가입 직후 계정 준비 중의 400뿐(기존) |

## spec과 달라진 점
- 360px 스크린샷에서 낱말 중간 줄바꿈과 줄 머리의 "·"가 보여 `word-break: keep-all`, "·"를 앞 항목에 붙이기로 고쳤다(SPEC "반응형·접근성"도 고침).
- 모두 0개·셀 수 없음일 때 머리 글자를 붙이지 않는다는 것을 SPEC "배치"에 적었다.

## 메모
- 규칙 문구 상수는 컴포넌트 파일에서 export하지 않는다(oxlint `only-export-components`). 테스트는 문구를 직접 적어 비교한다.
