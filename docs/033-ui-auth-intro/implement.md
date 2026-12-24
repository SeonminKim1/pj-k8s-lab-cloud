# IMPLEMENT: ui-auth-intro

## 진행 기록
- ▶ 1단계 (순차) T1 시작 — `AuthLayout`에 소개 문장을 넣고 테스트를 쓴다.
- ✔ T1 완료 — `AuthLayout.tsx`(`SERVICE_INTRO`, 브랜드 줄 아래 `p`, 주석을 로그인·가입 기준으로)·CSS(브랜드 줄 아래 여백 `--space-2`, `.intro`), `AuthLayout.test.tsx`(새, 2개). 예전 코드에서는 순서 테스트가 실패함을 확인. 확인 명령 5개 통과(테스트 1,240개).

## spec과 달라진 점
- 없음

## 완료 체크리스트
- [ ] `npm run lint`·`npm run format` 통과
- [ ] 레이어 규칙·에러 표현 준수
- [ ] spec의 화면 상태를 브라우저에서 확인 (`npm run dev`)
- [ ] `npm run typecheck`·`npm test`·`npm run build` 통과
- [ ] `npm run preview`, 360px·1280px, 브라우저 콘솔 에러 없음, web-design-guidelines 점검
- [ ] 이번 변경으로 틀려진 문서를 고침 (고친 문서: )
- [ ] task.md 체크리스트 모두 완료

## 메모
- 없음
