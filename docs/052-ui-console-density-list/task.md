# TASK: ui-console-density-list

## 실행 흐름
1. (병렬) T1, T2, T3, T4 — 서로 다른 파일이다. 작업 확인을 하나씩 받으므로 이 순서로 진행한다
2. (순차) T5 — 목록 표 화면은 유형 태그(T2), 행 값(T3), 상태 ⓘ(T4)를 쓴다
3. (순차) T6

## 작업
- [x] T1 [ui-console-density-list] 공통 크기: 상단바 48, 본문 여백, 페이지 제목 20, 버튼 32·28, 입력칸 32(768px 이상), 표 머리 36·행 44, 안내 띠·필터 줄 여백. 로그인·만들기·목록·상세·사용량·요금을 360px·1440px로 찍어 확인 — 선행: 없음
- [x] T2 [ui-console-density-list] 인스턴스 유형: 화면의 "크기" 문구 모두와 e2e 영역 이름, 유형 태그(`level` prop, 막대 + 이름, 막대 색. 목록·상세 개요·요금 표 첫 열, 상세 view에 단계), `--color-level` 삭제 + 컴포넌트·hook 테스트 — 선행: 없음
- [x] T3 [ui-console-density-list] 목록 행 값(types·lib·hook): 월 사용 칸·정렬 삭제, CPU·메모리 글자, 만든 시각 정확한 시각, `useMinuteClock`·레이아웃 이번 달 사용량 context 삭제 + lib·hook·레이아웃 테스트(옛 `?sort=usage` 포함) — 선행: 없음
- [x] T4 [ui-console-density-list] 설명 풍선 잠깐 열림(마우스 올림, `pointerType` 구분, 100ms 유예·풍선 위 유지, Esc, `role="status"` 밖 `aria-hidden`)과 고정 열림 전이 + `InfoTip` 테스트(038 초점·Esc 규칙 유지) — 선행: 없음
- [x] T5 [ui-console-density-list] 목록 표 화면: 열·폭·맞춤, 이름 본문색, 상태 ⓘ(버튼 이름에 짧은 사유), 꺼진 "열기" 글자만, 월 사용 열·머리 ⓘ 삭제, `InfoTip`의 `textTrigger` 삭제 + 컴포넌트·목록 화면 테스트, e2e 짧은 사유 검사를 ⓘ 이름으로. 시안과 360px·1280px·1440px 비교, 1440×900에 10행이 스크롤 없이 보이는지 스크린샷으로 확인 — 선행: T2, T3, T4
- [ ] T6 [ui-console-density-list] 확인과 문서: `npm run e2e`(겹침 검사), `npm run preview`, 브라우저 콘솔, 화면 점검(`web-design-guidelines`). `docs/ui-design.md`, 038·042·049·050 spec 한 줄씩, `console/CLAUDE.md`, `docs/getting-started.md` 화면 표 — 선행: T5
