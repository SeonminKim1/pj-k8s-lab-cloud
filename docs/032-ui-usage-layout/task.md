# TASK: ui-usage-layout

## 실행 흐름
1. (순차) T1
2. (순차) T2

## 작업
- [x] T1 [ui-usage-layout] components·pages 배치 변경 + 테스트: `UsageSummary`·`UsageWorkspaceTable` 제목 `h3`, `UsageMonthNav` 주석, `QuotaOverview` 제목 크기, `UsagePage`(월 사용량 `section`, 달 이동 줄 이동, 다시 시도 초점)와 CSS. `UsagePage.test.tsx`: 기존의 `region` "사용량" 단언을 `region` "월 사용량"으로 좁힌다. 세 상태 모두 달 제목·이전 달·다음 달·새로 고침이 `region` "월 사용량" 안에 있음, 버튼이 모두 그 안에만 있음("월 사용량" 영역 밖의 button 수가 쿼터 다시 시도뿐임으로 확인. `PageHeader`는 landmark가 없어 직접 묻지 않는다), 쿼터 영역은 그 영역 밖이고 앞에 옴(`compareDocumentPosition`), "다시 시도" 뒤 초점이 `h2` "월 사용량", "월 합계"·"workspace별 합계"가 `h3`. 확인 명령 5개 — 선행: 없음
- [x] T2 [ui-usage-layout] 확인 + 문서: 브라우저 확인(`npm run dev` + 로컬 백엔드): 세 상태에서 달 이동 줄 위치, 키보드 탭 순서, 다시 시도 초점, 360px·1280px 스크린샷을 `implement.md`에. `npm run preview`, 콘솔 에러 없음, `npm run e2e`(로컬 k3d 앱이 떠 있으면), 바뀐 화면 파일을 web-design-guidelines로 점검. 문서: `docs/023-ui-usage/spec.md`(달 이동 줄 위치, 다시 시도 초점, 화면 제목 기준 문장), `docs/025-ui-console-layout/spec.md`(`/usage` 머리 동작 자리, 다시 시도 초점 문장), `docs/029-ui-quota/spec.md`(영역 제목 크기), `docs/ui-design.md`(글자 단계에 영역 제목 20px, 사용량 배치), `console/CLAUDE.md` 고유 모듈(바뀐 것이 있으면), `docs/design-notes.md`(짧은 항목: 달과 무관한 값을 달 이동 아래에 두지 않기, 버린 선택지는 plan "설계 선택". 상태 구현 + 한눈에 보기 한 줄), `docs/roadmap.md`(체크, 현재 상태와 다음) — 선행: T1

위험한 작업(마이그레이션·권한·돈·동시성·외부 쓰기)이 없어 `(리뷰)` 작업은 없다.
