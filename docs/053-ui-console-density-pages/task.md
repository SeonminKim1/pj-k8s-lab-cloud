# TASK: ui-console-density-pages

## 실행 흐름
1. (병렬) T1, T2, T3 — 서로 다른 파일이다. 작업 확인을 하나씩 받으므로 이 순서로 진행한다
2. (순차) T4 — 상세 카드·개요·띠는 상세 값(T1)을 쓴다
3. (순차) T5 — 접속 카드는 복사됨(T2)을 쓰고, 같은 상세 화면 파일을 T4 뒤에 고친다
4. (순차) T6 — 사용량 화면은 비중(T3)을 쓴다. 상세와 파일이 겹치지 않지만 확인을 하나씩 받는다
5. (순차) T7

## 작업
- [x] T1 [ui-console-density-pages] 상세 값(types·lib): 상세 view에 로고·짧은 사유, 사양을 숫자·단위로(`specValueOf` export, `WorkspaceSpecValues`), `WorkspaceSpecText` 삭제 + `workspaceDetail` 테스트 — 선행: 없음
- [x] T2 [ui-console-density-pages] 복사됨(hook·lib): `useWorkspaceCopy`의 성공 토스트를 `copied`·`announcement`로(대상별 2초, 다시 누르면 다시 셈, 문장 하나는 마지막 성공에서 2초, 같은 문장도 비운 뒤 다음 틱에 채움, 토큰 다시 누르면 복사됨 끔, 실패면 그 대상 복사됨·문장 지움, 언마운트 정리), 실패 토스트 유지. `workspaceToast`의 복사 성공 토스트를 `copyAnnouncement`로 + hook·lib 테스트(URL 성공 뒤 토큰 성공의 타이머, 같은 대상 연속 성공) — 선행: 없음
- [x] T3 [ui-console-density-pages] 비중(lib): `UsageShare` 타입과 `amountShare`(`BigInt`, 합계 0원 · 0원 · 1% 미만 경계(`200·a < t`) · 0.5% 올림 경계 · 100%) + lib 테스트 — 선행: 없음
- [x] T4 [ui-console-density-pages] 상세 카드·개요·띠: 카드 여백, 개요(로고 · `SpecText` 단위 · 디스크 안내), 이번 달 사용(머리 링크 · 큰 숫자), 실패 · 자동 중지 띠, 목록 표의 `SpecCell`을 `SpecText`로 + 컴포넌트·상세 화면·목록 표 테스트. 시안 "상세"·"상세 · 실패"와 360px·1440px 비교 — 선행: T1
- [x] T5 [ui-console-density-pages] 접속 카드: `CopyField`(값 칸, 말줄임 + 툴팁, 복사 · 복사됨 · 꺼짐), 쓰는 법, 경고, 숨긴 status, 상세 화면 연결 + 컴포넌트·상세 화면 테스트(성공 토스트 검사를 복사됨 + status 문장으로). 시안과 360px·1440px 비교, 접근성 트리에서 status 문장 확인 — 선행: T2, T4
- [x] T6 [ui-console-density-pages] 사용량 화면: 쿼터 카드 머리 한 줄 · 20px, 차트 카드(월 합계 머리, 높이 160, `--color-chart`, 날짜별 값 보기 안으로, 사용량 없는 달), workspace별 합계 공통 표 + 비중 칸 + 컴포넌트·화면 테스트. 시안 "사용량"과 360px·1440px 비교, 1440×900에서 표 머리까지 보이는지 — 선행: T3
- [x] T7 [ui-console-density-pages] 확인과 문서: `npm run e2e`, `npm run preview`, 브라우저 콘솔, 화면 점검(`web-design-guidelines`). `docs/ui-design.md`, 027·029·032 spec 한 줄씩, `console/CLAUDE.md`, `docs/getting-started.md` 화면 표, `docs/design-notes.md`, 로드맵 — 선행: T5, T6
