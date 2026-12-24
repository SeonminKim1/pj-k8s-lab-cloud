# IMPLEMENT: ui-workspace-capacity-guide

## 진행 기록
| 작업 | 상태 | 확인 |
|---|---|---|
| T1 실행 여유 계산·카드 글자 | 완료 | `workspaceCapacity` 테스트(SPEC 예 3·1·0, 0에서 자르기, 한도 0, 제한 없음, 모두 0개, 빈 크기 목록, 쿼터 상태 × 크기 유무, 요약 줄). 사이드바 글자를 `summaryRunningParts`로 옮겨 `AppSidebar` 테스트 그대로 통과. lint·format·typecheck·`npm test`(1355) 통과 |
| T2 카드와 목록 화면 | 완료 | 컴포넌트 테스트 3, 목록 화면 테스트 7(빈 목록·필터 결과 없음에도, 불러오는 중·실패에는 없음, 쿼터·크기 모름, 모두 0개). lint·format·typecheck·`npm test`(1365)·build 통과. 로컬 k3d 앱 API에 붙인 dev 서버(Chromium)에서 small 하나를 실제로 만들어 "small 3개 · medium 1개 · large 0개"와 사이드바와 같은 요약 확인, 1280·360px 페이지 가로 넘침 0. 콘솔 에러는 가입 직후 계정 준비 중의 400뿐(기존) |
| T3 상단바·E2E·문서 | 완료 | 768px 미만 제품 이름 숨김: 360·767px에서 이름 상자 1px(화면 읽기에 남음), 768px에서 원래 크기. `deploy/install.sh local` 뒤 `npm run e2e` 2 passed(목록 단계에 카드 제목 확인 추가, 페이지 넘침 검사가 카드 포함). 로컬 배포 빌드에서 콘솔 에러 없음 |

## spec과 달라진 점
- 360px 스크린샷에서 낱말 중간 줄바꿈과 줄 머리의 "·"가 보여 `word-break: keep-all`, "·"를 앞 항목에 붙이기로 고쳤다(SPEC "반응형·접근성"도 고침).
- 모두 0개·셀 수 없음일 때 머리 글자를 붙이지 않는다는 것을 SPEC "배치"에 적었다.
- `/code-review` 반영(SPEC도 고침):
  - 모두 0개인데 CPU·메모리 사용량도 0이면(실행 한도 0) 중지 안내 대신 "실행 한도가 없어 지금은 실행할 수 없어요. 관리자에게 문의해 주세요."를 보인다. 실행 중이 0개여도 시작 중·중지 중인 것이 한도를 쓰면 중지 안내다.
  - 개수 한도가 0이고 지울 것도 없으면 삭제 안내 대신 "새로 만들 수 없어요"를 붙인다.
  - 상단바 이름 숨김 조건을 `not all and (min-width: 768px)`로 바꿔 메뉴 버튼 조건과 정확히 뒤집었다(확대로 폭이 소수일 때의 틈). Chromium·WebKit에서 767·768px 판정이 서로 반대임을 확인했다. 기존 `max-width: 767px`을 쓰는 다른 CSS는 그대로 둔다(이 기능 범위 밖).
  - 상단바 주석과 037 SPEC(제품 이름 말줄임, 360px 상단바 설명)을 039 동작에 맞췄다.

## 완료 체크리스트
- [x] `npm run lint`·`npm run format` 통과
- [x] 레이어 규칙(lib 계산 → hook이 Context에서 모음 → 컴포넌트는 그리기만)·에러 표현(새 `ErrorCode` 없음) 준수
- [x] SPEC 화면 상태를 브라우저에서 확인(실제 쿼터로 크기별 개수, 빈 목록, 360·1280px)
- [x] `npm run typecheck`·`npm test`(1365)·`npm run build` 통과. 규칙마다 테스트 있음
- [x] 스택 추가 완료 항목: 빌드 결과는 로컬 배포(콘솔 이미지가 `npm run build` 결과)에서 확인, 360px·데스크톱 레이아웃, 브라우저 콘솔 에러 없음, web-design-guidelines 점검(아래)
- [x] 틀려진 문서 고침: `docs/ui-design.md`(카드, 좁은 화면 상단바), `console/CLAUDE.md` 고유 모듈, `docs/getting-started.md` 화면 표, `docs/design-notes.md` 38절·한눈에 보기, `docs/roadmap.md`
- [x] task.md 체크리스트 모두 완료

## web-design-guidelines 점검
- 고치지 않은 지적: 숫자와 단위 사이 줄바꿈 금지(`1.5&nbsp;vCPU`). 보조 줄이 짧아 360px에서 한 줄에 들어가고, `formatCpu`·`formatBytes`는 다른 화면과 함께 써서 바꾸면 범위가 넓어진다.
- 그 밖(제목 단계 `h1` → `h2`, 장식 "·" `aria-hidden`, 넘침 처리)은 지적 없음.

## 메모
- 규칙 문구 상수는 컴포넌트 파일에서 export하지 않는다(oxlint `only-export-components`). 테스트는 문구를 직접 적어 비교한다.
