# IMPLEMENT: ui-console-density-pages

## 진행 기록
- ▶ 1단계 T1 시작 — 상세 view에 로고·짧은 사유를 더하고 사양을 숫자·단위로 나눈다.
- ✔ T1 완료 — `WorkspaceDetailView`에 `logo`(`logoOf`)·`failureShort`(실패일 때만 `failureShortLabel`)를 더하고, `spec`을 `WorkspaceSpecValues`(숫자·단위, `specValueOf` export)로 바꿨다. `WorkspaceSpecText`는 지웠다. 개요 화면은 컴파일되도록 "숫자 단위" 글자로만 임시로 잇는다(모양은 T4). lint·typecheck·format, 테스트 1549개 통과. 짧은 사유의 실패 조건을 빼면 테스트 2개가 실패함을 확인했다.
- ▶ T2 시작 — 복사 성공을 토스트 대신 복사됨 상태와 읽기 문장으로 알린다.
- ✔ T2 완료 — `useWorkspaceCopy`가 `copied`(대상별 2초, 다시 누르면 다시 셈)와 `announcement`(문장 하나, 마지막 성공에서 2초, 비운 뒤 다음 틱에 채움)를 돌려준다. 토큰을 다시 누르면 복사됨을 바로 끄고, 실패하면 그 대상의 복사됨·문장을 지운 뒤 실패 토스트(그대로). 언마운트에 타이머를 모두 지운다. `successToast`의 복사 분기는 null, 문장은 `copyAnnouncement`(lib). hook 테스트 8개 추가·2개 수정, 상세 화면 테스트는 성공 토스트가 없음을 보도록 고쳤다(복사됨 화면 검사는 T5). 문장 비우기와 대상 구분을 각각 빼면 테스트가 실패함을 확인했다. lint·typecheck·format, 테스트 1558개 통과.
- ▶ T3 시작 — workspace별 합계의 그 달 금액 비중을 정수로 계산한다.
- ✔ T3 완료 — `UsageShare`(none·zero·under·percent)와 `amountShare`(금액 문자열 → 1/100원 `BigInt`, `(200·a + t) ÷ (2·t)`, `200·a < t`면 under)를 더했다. 052에서 지운 `amountCents`는 모듈 안 함수로 되살렸다. 테스트 6개(합계 0원, 0원, 0.5% 경계 두 쌍, 49.5%·49.4%·62.525%, 100%, 2^53을 넘는 값). 버림으로 바꾸면 2개, 경계를 `<=`로 바꾸면 1개가 실패함을 확인했다. lint·typecheck·format, 테스트 1564개 통과.
- ▶ T4 시작 — 상세 카드 여백, 개요(로고·단위·디스크 안내), 이번 달 사용, 실패·자동 중지 띠.
- ✔ T4 완료 — `SpecText`(숫자 + 12px 단위)를 뽑아 목록 표의 `SpecCell`을 대신하고 개요의 CPU·메모리·디스크에도 쓴다. 타입 앞 Jupyter 로고(`alt=""`), 디스크 "과금하지 않아요"는 같은 줄 오른쪽 보조 글자. 이번 달 사용은 머리 오른쪽 "사용량 보기" 링크와 20px 숫자(금액은 브랜드색) `dl`. 카드 안쪽 16px·카드 사이 12px·행 간격 6px. 실패·자동 중지 띠는 안쪽 8 · 12px로 맞추고 앞에 굵은 짧은 사유·"자동 중지"를 둔다. 테스트 3개 추가(`SpecText` 2, 이번 달 사용 이름-값 쌍), 상세 화면 테스트 3개 보강(로고 alt, 띠의 굵은 말). 굵은 말을 빼면 2개, 로고 alt를 채우면 1개가 실패함을 확인했다. 1440·360px 상세(실행 중·실패·자동 중지)에서 넘침 없음. lint·typecheck·format, 테스트 1567개 통과.
- ▶ T5 시작 — 접속 카드: 값 칸 둘, 복사됨, 쓰는 법, 경고, 숨긴 status.
- ✔ T5 완료 — `CopyField`(라벨 `dt` + 36px 값 칸 `dd`: 글자는 고정폭·말줄임·잘렸을 때만 `Tooltip`, 없음 안내, 가린 점 24개 `aria-hidden` + 숨긴 "화면에 보이지 않아요", 오른쪽 복사 버튼 최소 72px)를 새로 두고 `WorkspaceAccessPanel`을 쓰는 법 · URL · 토큰 · 경고 · 늘 그린 숨긴 `role="status"`로 바꿨다. `useWorkspaceDetail`이 `copied`·`copyAnnouncement`를 넘긴다. URL이 없으면 "실행되면 보여요". 안 쓰게 된 `DetailCard`의 `.sub`는 지웠다. 테스트: `CopyField` 5개, 상세 화면은 쓰는 법·경고·빈 status, 복사 뒤 두 버튼 "복사됨"(이름 그대로)과 status 문장. 꺼진 버튼의 복사됨 숨김, 점의 `aria-hidden`, status 연결을 각각 빼면 테스트가 실패함을 확인했다. 1440·360px에서 실행 중·복사됨·실패 화면, 잘린 URL 툴팁, status 문장("ml-practice 토큰을 복사했어요")을 확인했고 넘침·콘솔 에러는 없다. lint·typecheck·format, 테스트 1572개 통과.
- ▶ T6 시작 — 사용량 화면: 쿼터 카드, 차트 카드, workspace별 합계 공통 표와 비중.
- ✔ T6 완료 — 쿼터 카드는 머리 한 줄(제목 · 남은 양 12px) → 20px 숫자 → 막대, 안쪽 12 · 16px(높이 94px, 값이 오기 전 자리도 94px로 맞춰 아래가 밀리지 않는다). 월 합계는 차트 카드 머리(`UsageSummary`, 제목 "월 합계"는 숨긴 글자, 카드 `section`의 이름)로 옮기고, 차트 160px · `--color-chart`, 날짜별 값 보기와 사용량 없는 달의 문장을 카드 안에 뒀다. workspace별 합계는 `Table.module.css`(스크롤 영역 "workspace별 합계 표", 첫 열 고정, `<colgroup>` 200·180·120·140, 좁으면 이름 140)와 비중 칸(장식 막대 120×6 + `formatShare` 글자). 테스트: `formatShare` 4개, 표 3개, 쿼터 머리 순서 1개, 화면 테스트(비중 열·카드 안 날짜별 값 보기·빈 달 문장) 보강. 막대의 `aria-hidden`을 빼거나 합계 0원에 막대를 그리면 테스트가 실패함을 확인했다. 1440×900에서 표 머리 아래 끝이 714px(한도에 닿은 긴 문장이면 732px)로 스크롤 없이 보이고, 360px은 넘침 없음, 콘솔 에러 없음. lint·typecheck·format·build, 테스트 1580개 통과.
- ▶ T7 시작 — e2e·preview·화면 점검과 문서.
- ✔ T7 완료 — `deploy/install.sh local` 뒤 `npm run e2e` 2개 통과. 처음에는 레이아웃 e2e가 둘 실패했다: (1) 상세 실패 띠를 글자가 실패 문장과 같은 `<p>`로 찾는데 053에서 앞에 짧은 사유를 붙였다 → 기대 글자를 "짧은 사유 + 문장"으로 고쳤다. (2) 목록 ⓘ 풍선 상자를 누른 직후 재면 가끔 null이었다(052부터 있던 흔들림. 잠깐 열림이 고정 열림으로 바뀌며 풍선이 다음 틱에 다시 자리를 잡는다) → 고정 열림(`aria-expanded`)을 확인하고 50ms 사이 두 번 같은 상자가 잡힐 때까지 기다리게 했다. 고친 뒤 6번 연속 통과. `npm run preview`(빌드 결과)로 상세(실행 중·복사됨·실패)·사용량(일반·빈 달)을 1440·360px에서 찍어 넘침·콘솔 에러가 없음을 확인했다. `web-design-guidelines` 점검: URL 값에 `translate="no"`를 더했다. 문서: `docs/ui-design.md`(차트 색, 요약 숫자 20px, 고정폭 글꼴, 카드·사양 값·알림 띠·복사 값 칸·사용량 표·쿼터 카드·월 합계), 024 SPEC(`--color-chart`, `success` 버튼, `--font-mono`), 027·029·032 SPEC 한 줄씩, `console/CLAUDE.md`(복사 결과, 공통 표, 비중, 토큰), `docs/getting-started.md` 화면 표, `docs/design-notes.md` 53절과 "한눈에 보기" 두 줄, 로드맵 완료 표시.

## spec과 달라진 점
- 실패 띠는 이미 띠 모양이었다(SPEC의 "지금 붉은 글자"는 틀린 표현). SPEC을 "안쪽 여백을 줄인다"로 고쳤다. 자동 중지 띠는 테두리·`--color-bg-soft`·보조 글자색에서 SPEC대로 `--color-bg-muted`·본문색으로 바꿨다.
- 복사됨 성공색은 `Button`에 `success` 종류를 더해 그린다(`className`으로 색을 덮지 않는 규칙). 고정폭 글꼴은 토큰 `--font-mono`(시스템 글꼴)로 더했다. PLAN의 변경 파일에 없던 `Button.tsx`·`.module.css`·`tokens.css`가 바뀌었고, 024 SPEC의 Button 표·토큰 표는 T7에서 고친다.
- 한도에 닿은 쿼터 카드의 긴 문장("한도에 닿았어요. …")은 넓은 화면에서도 제목 아래 줄로 내려가 그 카드만 18px 높아진다(SPEC의 "좁으면 아래로"와 같은 동작). 줄이지 않고 그대로 둔다.

## 완료 체크리스트
- [x] `npm run lint`, `npm run format` 통과
- [x] 레이어 규칙·에러 표현 준수
- [x] spec의 화면 상태·사용자 동작을 브라우저에서 확인
- [x] `npm run typecheck`, `npm test`, `npm run build` 통과
- [x] `npm run preview`, 360px·데스크톱 레이아웃(가장 긴 값), 브라우저 콘솔, `web-design-guidelines` 점검
- [x] 이번 변경으로 틀려진 문서를 고침
- [x] task.md 체크리스트 모두 완료

## 메모
- `web-design-guidelines`에서 고치지 않은 것: 복사됨 버튼은 hover 모양이 바뀌지 않는다(2초 뒤 기본으로 돌아가는 결과 표시라 일부러 둔다). 사용량 표의 이름 칸은 링크가 아니라 키보드 초점으로 툴팁을 열 수 없다(화면 읽기는 전체 이름을 읽고, 052 목록 표와 같은 방식).
- 독립 리뷰(TASK 뒤, 작은 기능이라 한 번): 고칠 것 5건 반영(비중 합 완료 기준, 반올림 식, 문장 타이머 하나, 복사됨에서 다시 누름·실패, 빠진 파일 `workspaceToast`·`WorkspaceTable`). 정해 두면 좋은 것 중 꺼진 버튼은 "복사"로 보이기, `WorkspaceSpecValues` 타입을 반영했다. 같은 문장 다시 읽히기는 T2 테스트와 T7 확인에서 본다.
- 유저 요청으로 상세 화면 작업을 카드·개요·띠(T4)와 접속 카드(T5)로 나눴다.
