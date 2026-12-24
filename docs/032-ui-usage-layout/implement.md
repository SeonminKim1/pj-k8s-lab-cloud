# IMPLEMENT: ui-usage-layout

## 진행 기록
- ▶ 1단계 (순차) T1 시작 — 달 이동 줄을 "월 사용량" 영역 머리로 옮기고 테스트를 맞춘다.
- ✔ T1 완료 — `UsagePage`(월 사용량 `section`, 다시 시도 초점 `h2`)·CSS, `UsageSummary`·`UsageWorkspaceTable` 제목 `h3`, `QuotaOverview` 제목 20px, `UsageMonthNav` 주석. `UsagePage.test.tsx` 15개 통과(새 5개). 옛 배치로 되돌리면 8개가 실패함을 확인. 확인 명령 5개 통과(테스트 1,238개).

## spec과 달라진 점
- 없음

## 완료 체크리스트
- [ ] `npm run lint`·`npm run format` 통과
- [ ] 레이어 규칙·에러 표현 준수
- [ ] spec의 화면 상태·사용자 동작을 브라우저에서 확인 (`npm run dev`)
- [ ] `npm run typecheck`·`npm test`·`npm run build` 통과
- [ ] `npm run preview`, 360px·1280px, 브라우저 콘솔 에러 없음, web-design-guidelines 점검
- [ ] 이번 변경으로 틀려진 문서를 고침 (고친 문서: )
- [ ] task.md 체크리스트 모두 완료

## 메모
- 없음
