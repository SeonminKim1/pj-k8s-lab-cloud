# TASK: ui-auth-intro

## 실행 흐름
1. (순차) T1
2. (순차) T2

## 작업
- [ ] T1 [ui-auth-intro] components 소개 문장 + 테스트: `AuthLayout.tsx`(`SERVICE_INTRO`, 브랜드 줄 아래 `p`, 컴포넌트 주석을 로그인·가입 기준으로)·CSS. `AuthLayout.test.tsx`: 문장이 spec 문구 그대로 보임, 순서가 브랜드 → 소개 → `h1`(`compareDocumentPosition`), `showBrand={false}`면 없음. 확인 명령 5개 — 선행: 없음
- [ ] T2 [ui-auth-intro] 확인 + 문서: 브라우저 확인(`npm run dev`, API 없이도 화면은 그려진다): `/login`·`/signup`을 360×640·1280px에서 스크린샷, 가장 긴 경우(로그인 + 세션 만료 안내, 가입)에 이메일 입력칸 아래 끝이 640px 안인지 재기, 가로 넘침 0, 콘솔 에러 없음. `npm run preview`, web-design-guidelines 점검. 문서: `docs/019-ui-login/spec.md`(로그인·가입 화면 상태 표), `docs/design-notes.md`(설계 고민이 없으면 항목 없이 한눈에 보기도 생략. 이유를 `implement.md`에), `docs/roadmap.md`(체크, 10 마일스톤 완료, 현재 상태와 다음) — 선행: T1

위험한 작업이 없어 `(리뷰)` 작업은 없다.
