# IMPLEMENT: ui-auth-intro

## 진행 기록
- ▶ 1단계 (순차) T1 시작 — `AuthLayout`에 소개 문장을 넣고 테스트를 쓴다.
- ✔ T1 완료 — `AuthLayout.tsx`(`SERVICE_INTRO`, 브랜드 줄 아래 `p`, 주석을 로그인·가입 기준으로)·CSS(브랜드 줄 아래 여백 `--space-2`, `.intro`), `AuthLayout.test.tsx`(새, 2개). 예전 코드에서는 순서 테스트가 실패함을 확인. 확인 명령 5개 통과(테스트 1,240개).
- ■ 1단계 완료 — 다음: 2단계 T2 (브라우저 확인과 문서)
- ▶ 2단계 (순차) T2 시작 — 360×640·1280px에서 가장 긴 경우를 재고 문서를 맞춘다.
- ✔ T2 완료 — 아래 "브라우저 확인". 1280px에서 "실행 중/인"으로 낱말이 갈려 `.intro`에 `word-break: keep-all`을 더했다. 문서 3개 고침.

## 브라우저 확인
`npm run dev`(API 없이), Playwright. 세션 만료 안내는 유효한 모양의 토큰을 두고 API를 401 `auth_invalid_token`으로 바꿔 끼워 띄웠다.

| 화면 | 이메일 입력칸 아래 끝 / 화면 높이 | 가로 넘침 |
|---|---|---|
| 360 로그인 | 275 / 640 | 0 |
| 360 가입 | 275 / 640 | 0 |
| 360 로그인 + "로그인이 만료됐어요" 안내(가장 긴 경우) | 338 / 640 | 0 |
| 1280 로그인 / 가입 / 로그인 + 안내 | 323 / 323 / 386 (높이 800) | 0 |

- 소개 문장은 360px에서 두 줄, 1280px(카드 400px)에서 두 줄. `keep-all` 뒤 낱말 중간에서 갈리지 않는다.
- 브라우저 콘솔: 일부러 만든 401만 있다. 그 밖의 에러·경고 없음.
- `npm run preview`로 같은 확인을 다시 돌려 같은 값.
- 스크린샷: 세션 임시 폴더(360·1280 × login, signup, login-expired). 저장소에는 넣지 않는다.

## web-design-guidelines 점검
바뀐 파일: `AuthLayout.tsx`·`.module.css`.
- 읽는 순서(브랜드 → 소개 → `h1` → 안내 → 폼)가 화면 순서와 같다. 제목 단계·랜드마크는 그대로다.
- 고치지 않은 것: `text-wrap: pretty`(`keep-all`로 낱말 갈림은 없어졌고, 두 줄 문장이라 마지막 줄 외톨이 문제가 크지 않다).

## 리뷰 반영
- `/code-review`(nit 1건): `SERVICE_INTRO`의 `export`를 뺐다. 쓰는 곳이 없고, 테스트가 상수를 가져다 쓰면 spec 문구와의 대조가 무의미해진다(테스트는 spec 문장을 직접 적는다).

## spec과 달라진 점
- 소개 문장에 `word-break: keep-all`을 더했다(spec 배치 표에도 반영).

## 설계 기록
- `docs/design-notes.md`에 항목을 더하지 않았다. 문장 한 줄을 공통 카드에 넣은 일이라 버린 선택지나 어려운 문제가 없다. 문구를 과금 기준에 맞춘 것("실행 중인")은 spec에 적었다.

## 완료 체크리스트
- [x] `npm run lint`·`npm run format` 통과
- [x] 레이어 규칙·에러 표현 준수(components만, 새 에러 없음)
- [x] spec의 화면 상태를 브라우저에서 확인 (`npm run dev`)
- [x] `npm run typecheck`·`npm test`·`npm run build` 통과
- [x] `npm run preview`, 360px·1280px, 브라우저 콘솔 에러 없음, web-design-guidelines 점검
- [x] 이번 변경으로 틀려진 문서를 고침 (고친 문서: `docs/019-ui-login/spec.md` 로그인·가입 상태 표, `docs/roadmap.md` 체크·10 마일스톤 완료·현재 상태와 다음. `docs/getting-started.md`는 동작이 바뀌지 않아 그대로)
- [x] task.md 체크리스트 모두 완료

## 메모
- 없음
