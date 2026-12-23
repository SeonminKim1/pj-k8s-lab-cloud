# IMPLEMENT: ui-workspace-detail

## 진행 기록
- ▶ 1단계 (병렬) T1, T3 시작 — 상세에 쓸 타입·에러·순수 로직, 목록 표의 동작·요금 표시를 공통 컴포넌트로 뺀다
- ✔ T1 완료 — `types/workspace.ts`(`WorkspaceDetailView`), `types/usage.ts`(`MonthUsageSelection`), `errors/AppError.ts`(`WORKSPACE_TOKEN_NOT_READY`, `CLIPBOARD_WRITE_FAILED`), `lib/workspaceDetail.ts`(새) + 테스트 17개, `lib/workspaceToast.ts`(복사 토스트, 다시 시도 안내 문구). 확인 명령 통과(전체 테스트 1014개)
- ✔ T3 완료 — `components/WorkspaceActions.tsx`(주 버튼 + `⋯` 메뉴, 주 버튼 크기 `size` prop), `components/PriceText.tsx`(요금 문구)를 `WorkspaceTable.tsx`에서 옮김. CSS도 함께 옮김. 새 테스트 2파일, 기존 표 테스트 그대로 통과(전체 1022개)
- ■ 1단계 완료 — 다음: 2단계 T2(클립보드 래퍼)

## spec과 달라진 점
- 없음

## 완료 체크리스트
- [ ] `npm run lint`·`npm run format` 통과
- [ ] 레이어 규칙·에러 표현 준수
- [ ] spec의 정상·에러 케이스를 브라우저에서 확인(`npm run dev`)
- [ ] `npm run typecheck`·`npm test`·`npm run build` 통과
- [ ] `npm run preview`, 360px·데스크톱 레이아웃, 브라우저 콘솔 에러·경고 없음
- [ ] `docs/getting-started.md` 화면 표 등 관련 문서 갱신
- [ ] task.md 체크리스트 모두 완료

## 메모
