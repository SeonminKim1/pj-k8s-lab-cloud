# IMPLEMENT: ui-design-system

## 진행 기록
- ▶ 1단계 (순차) T1 시작 — 글꼴 설치, 디자인 값 파일, 전역 기본값
- ✔ T1 완료 — `pretendard` 1.3.9 설치, `src/styles/tokens.css`, `main.tsx`(글꼴 → tokens → index → App 순서), `index.css`(`body` 14px·글꼴·색, 폼 요소 글꼴 상속). 확인 명령 통과(테스트 721개). 빌드: 첫 조각 JS 297.61kB → 297.60kB(그대로), 첫 CSS 8.25kB(gzip 2.17kB) → 57.55kB(gzip 17.67kB, 늘어난 것은 대부분 `@font-face` 92개), woff2 92개가 `dist/assets`에 들어감(브라우저는 쓴 글자의 묶음만 받는다, T7에서 확인)

## spec과 달라진 점
- 디자인 값에 `--color-text-on-brand`(채운 버튼 글자)와 `--focus-ring-offset`을 더하고 그림자 값을 적었다(spec.md 반영).
- 폼 요소(`button`·`input`·`select`·`textarea`)가 본문 글꼴을 상속하게 `index.css`에 한 규칙을 더했다. 브라우저 기본값은 폼 요소에 시스템 글꼴을 쓴다.

## 완료 체크리스트
- [ ] `npm run lint`, `npm run format` 통과
- [ ] 레이어 규칙 준수(components는 표시만), 새 `ErrorCode` 없음
- [ ] SPEC의 화면별 모양을 브라우저에서 확인(T7)
- [ ] `npm run typecheck`, `npm test`, `npm run build` 통과, 기존 테스트 파일 수정 없음
- [ ] `npm run preview` 확인, 360px·데스크톱, 브라우저 콘솔 에러·경고 없음
- [ ] `console/CLAUDE.md`, `docs/design-notes.md`, `docs/roadmap.md` 갱신(README 화면 표는 새 화면이 없어 그대로)
- [ ] task.md 체크리스트 모두 완료

## 메모
- T1 뒤 T2 전까지 입력칸 글자가 14px이다(`TextField`가 `font: inherit`). T2에서 16px로 정한다.
