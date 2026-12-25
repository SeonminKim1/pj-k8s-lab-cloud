# TASK: ui-console-copy-polish

## 실행 흐름
1. (묶음) T1, T2, T3, T4 — 한 번에 구현하고 작업 확인도 한 번 받는다. 커밋은 작업별로 나눈다
2. (순차) T5

T1~T4는 서로 다른 컴포넌트라 코드 의존이 없다(T4의 `UsagePage.tsx`는 T3의 점선과 같은 파일이라 T3 뒤에 한다). 위험한 작업(돈·권한·동시성 등)은 없어 작업 리뷰는 없다.

## 작업
- [x] T1 [ui-console-copy-polish] 실행 여유와 요금 카드: 제목, `CapacityPart` 강조(1개 이상·제한 없음), 규칙 강조 낱말 + 테스트(lib, 카드, 목록 화면 카드 이름), E2E 카드 제목 — 선행: 없음
- [x] T2 [ui-console-copy-polish] 만들기 대화상자 요금 안내: 머리 + 세 줄 목록 + 테스트 — 선행: 없음
- [x] T3 [ui-console-copy-polish] 사용량 쿼터 영역: 제목 "지금 실행 중인 자원", 보조 문장 삭제, 월 사용량 위 점선 + 테스트 — 선행: 없음
- [x] T4 [ui-console-copy-polish] 달 이동 줄 아이콘 버튼 셋(꺾쇠가 달 제목을 감싸는 순서)과 불러오는 중 회전 + 테스트 — 선행: T3
- [x] T5 [ui-console-copy-polish] 360·1280px 스크린샷 확인(목록 카드, 만들기 대화상자, 사용량 화면, 회전), `web-design-guidelines` 점검, E2E, 문서 갱신(039·022·029·032·023·024 spec, `docs/ui-design.md`, `docs/getting-started.md`, `console/CLAUDE.md`, `docs/design-notes.md`, 로드맵), 주석의 옛 이름, implement.md — 선행: T1~T4
