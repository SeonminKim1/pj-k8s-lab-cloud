# IMPLEMENT: ui-console-density-list

## 진행 기록
- ▶ 1단계 T1 시작 — 공통 크기(상단바·버튼·입력칸·표·제목·여백)를 줄인다.
- ✔ T1 완료 — 상단바 48, 버튼 `md`·`icon` 32 · `sm`·`iconSm` 28, 입력칸·검색·선택칸 768px 이상 32px·14px, 표 머리 36 · 행 44, 페이지 제목 20, 본문 위 16 · 아래 32, 안내 띠·필터 줄 여백. 토스트의 ✕ 자리(28px)도 맞췄다. lint·typecheck·테스트(1565) 통과. 로그인·만들기·목록·상세·사용량·요금을 360px·1440px로 찍어 가로 넘침이 없음을 확인했다.

## spec과 달라진 점
- 없음

## 완료 체크리스트
- [ ] `npm run lint`, `npm run format` 통과
- [ ] 레이어 규칙·에러 표현 준수
- [ ] spec의 화면 상태·사용자 동작을 브라우저에서 확인
- [ ] `npm run typecheck`, `npm test`, `npm run build` 통과
- [ ] `npm run preview`, 360px·데스크톱 레이아웃(가장 긴 값), 브라우저 콘솔, `web-design-guidelines` 점검
- [ ] 이번 변경으로 틀려진 문서를 고침
- [ ] task.md 체크리스트 모두 완료

## 메모
