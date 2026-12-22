# TASK: ui-design-system

## 실행 흐름
1. (순차) T1
2. (순차) T2
3. (병렬) T3, T4, T5
4. (순차) T6
5. (순차) T7
6. (순차) T8

- 병렬 묶음은 서로의 코드를 쓰지 않는다는 뜻이다. 진행은 하나씩 한다(작업 확인).
- 작업마다 끝나면 `console/`에서 `npm run lint`, `npm run format`, `npm run typecheck`, `npm test`, `npm run build`가 통과해야 한다. **기존 테스트 파일은 고치지 않는다**(PRD "화면 동작은 바꾸지 않는다"). 고쳐야 하면 멈추고 묻는다.
- 이슈 트래커가 설정돼 있지 않아 이슈는 만들지 않는다.
- `types`·`data`·`lib`·`hooks`를 바꾸지 않아 스택 기본 순서(T1 types ~ T5 hook)가 없다. 기반 → 공통 컴포넌트 → 화면 묶음 순서다.
- 색 검사 테스트(T6)는 모든 화면을 바꾼 뒤에 더한다. 먼저 더하면 T3~T5 동안 `npm test`가 실패한다.

## 작업
- [ ] T1 [ui-design-system] 기반: `npm install pretendard`, `src/styles/tokens.css`(SPEC "디자인 값" 전부), `main.tsx` import 순서(글꼴 → tokens → index), `index.css`의 `body`(글꼴, 14px, 글자색, 배경). 빌드 출력에서 woff2가 dist에 들어가고 첫 조각 JS 크기가 그대로인지 본다 — 선행: 없음
- [ ] T2 [ui-design-system] 공통 컴포넌트 + 테스트: `Button`(종류 4, 크기 2, `block`, 꺼짐 선택자, `:focus-visible`), `BrandMark`, `SubmitButton`을 `Button`으로 감싸기(자체 CSS 삭제), `StatusBadge`(앞 표시, 색 표, 움직임 줄이기), `TextField.module.css`. 테스트 `Button.test.tsx`(이름으로 찾기, `type` 기본 `button`, `disabled`면 클릭 안 됨, `ref`), `StatusBadge.test.tsx`(문구 그대로, 앞 표시 `aria-hidden`) — 선행: T1
- [ ] T3 [ui-design-system] 로그인·공통 틀: `AuthLayout`(브랜드 표시, 카드), `authPage.module.css`, `AppHeader`(브랜드 표시, `ghost` `sm` 버튼 2개, 지금 화면 링크), `ConsoleLayoutPage.module.css`, `NoticeBar`(닫기 `ghost` `sm`, 색), `FormAlert.module.css`, `ErrorBoundary`("다시 시도" `primary`) — 선행: T2
- [ ] T4 [ui-design-system] 목록·만들기: `WorkspaceCard`(버튼 4개 종류, 만든 시각 숫자 폭), `WorkspaceListPage`(만들기 `primary`, 다시 시도 `secondary`, 제목), `WorkspaceCreateDialog`(닫기 `ghost` `sm`, 취소·크기 다시 시도 `secondary`, 라디오 카드, 가격 숫자 폭, 뒤 배경·그림자) — 선행: T2
- [ ] T5 [ui-design-system] 사용량: `UsageMonthNav`(버튼 3개 `secondary` `sm`), `UsageDailyChart`(색 props 지우고 `className` + CSS), `UsageSummary`·`UsageTable`(색, 숫자 폭), `UsagePage`(다시 시도 `secondary`, 색) — 선행: T2
- [ ] T6 [ui-design-system] 색 검사: `scripts/noHardcodedColors.test.ts`(PLAN 설계 결정: `node:fs`로 읽기, `rgba?(`·`hsla?(`·`#16진수`·CSS 이름 색, 읽은 파일 0개·빈 파일이면 실패, 테스트 파일과 `tokens.css` 제외). 일부러 `.module.css`에 `#fff`와 `white`를, `.tsx`에 `#fff`를 하나씩 넣어 각각 실패하는 것을 확인하고 되돌린다 — 선행: T3, T4, T5
- [ ] T7 [ui-design-system] 브라우저 확인(`npm run dev` + 로컬 백엔드·operator·k3d): 로그인·가입(에러 표시 포함), 목록(실행 중·준비 중·중지됨·실패 배지, 버튼 종류, 처리 중 꺼짐), 만들기 대화상자(크기 선택, 이름 에러), 사용량(차트 막대·격자·hover 색이 CSS로 칠해짐), 키보드만으로 초점 테두리, 움직임 줄이기 설정에서 배지 멈춤, 360px과 데스크톱, 콘솔 에러·경고 없음, `npm run preview`와 Network에서 woff2를 일부만 받음. 화면마다 스크린샷을 `implement.md`에 남긴다 — 선행: T6
- [ ] T8 [ui-design-system] 문서: `console/CLAUDE.md` 고유 모듈(PLAN "문서" 행), `docs/design-notes.md`(문제 → 선택지 → 결정 → 대가 → 검증, "한눈에 보기" 한 줄), `docs/roadmap.md` 체크, `implement.md` 완료 체크리스트. README 화면 표는 새 화면이 없어 바꾸지 않는다 — 선행: T7
