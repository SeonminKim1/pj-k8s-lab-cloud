# PLAN: ui-login-trial

## 변경 파일
경로는 `console/` 기준이다.

| 레이어 | 파일 | 바뀌는 것 |
|---|---|---|
| types | `src/types/auth.ts` | `TRIAL_USER_ID = 'trial'`(콘솔에서 유일한 정의) |
| errors | `src/errors/AppError.ts` | `AUTH_RATE_LIMITED`를 `ErrorCode`와 `SERVER_ERRORS`에 |
| data | `src/data/authRepository.ts` | `trialLogin(signal)`: 본문 없이 `POST /auth/trial`. 응답 검사는 `login`과 같은 함수(`parseLoginResult`)로 뽑아 함께 쓴다 |
| lib | `src/lib/authFormReducer.ts` | `submit` 동작에 선택 `via: 'form' \| 'alternate'`(기본 `'form'`, 가입 폼은 그대로), 상태에 `pendingVia`(처리 중인 쪽, 아니면 null). `submitting`은 남긴다(가입 화면이 4곳에서 쓴다). 두 값은 `submit`·`failed` 두 곳에서만 함께 바뀌어 어긋나지 않는다. 상태 전체를 비교하는 기존 테스트에 `pendingVia`를 더한다 |
| hooks | `src/hooks/useAuthForm.ts` | 설정에 선택 `alternate(signal)`, 반환에 `submitAlternate()`(설정에 `alternate`가 없으면 아무 일도 하지 않는다고 타입 주석에 적는다. 가입 폼은 부르지 않는다). 시작·실패 처리를 제출과 같은 내부 함수로 묶어 `submittingRef`·`AbortController`·실패 처리를 함께 쓴다. 대안 동작은 콘솔 검증을 하지 않는다 |
| hooks | `src/hooks/useLoginForm.ts` | `alternate`로 체험 로그인: `trialLogin` → 취소면 버림 → 저장 → 바로 이동(로그인과 같은 순서) |
| pages | `src/pages/LoginPage.tsx`, `src/pages/authPage.module.css` | `<form>` 밖, "가입하기" 줄 위에 구분 줄, "체험하기"(`Button` `secondary` `block` `type="button"`), 안내 한 줄(`aria-describedby`). 로그인 버튼은 `busy={pendingVia === 'form'}`, `locked={pendingVia === 'alternate'}`. 체험하기는 `aria-disabled={submitting}`, 문구는 `pendingVia === 'alternate'`일 때만 "들어가는 중…" |
| components | `src/components/SubmitButton.tsx` | 변경 없음. 체험 중 잠금은 기존 `locked`로 한다 |
| components | `src/components/AppTopBar.tsx` | 머리 글자: `id === TRIAL_USER_ID`면 "체험 계정" |
| 계약 | `src/test/apiExamples.ts`, `scripts/apiContract.test.ts` | 체험 로그인 응답 예시, `TARGETS`에 한 줄 |

- 체험하기를 별도 hook으로 두지 않는다. 겹침을 막는 ref와 에러 자리가 폼 흐름 안에 있어, 따로 두면 둘을 바깥으로 꺼내 공유해야 한다(spec "두 흐름은 로그인 폼 흐름 하나 안에 둔다"). `console/CLAUDE.md`의 `useAuthForm` 행("다른 폼이 같은 흐름이 필요하면 일반화를 먼저 검토")에 따라 폼 hook을 넓힌다.

## 데이터 변경
- 없음(`localStorage` 형식 그대로).

## 외부 의존성
- 없음.

## 테스트
| 대상 | 보는 것 |
|---|---|
| `authRepository` | 체험 로그인 요청(메서드·경로·본문 없음), 응답 검사(빈 토큰·잘못된 `expires_in`은 `UNKNOWN_ERROR`), 429는 `AUTH_RATE_LIMITED` |
| `authFormReducer` | `via`별 `pendingVia`, 처리 중 두 번째 시작 무시, 실패하면 `pendingVia` null |
| `SignupPage` | 가입 429 → `AUTH_RATE_LIMITED` 폼 에러 |
| `LoginPage` | 로그인 처리 중 체험하기 잠김·문구 "체험하기" 그대로, 체험하기 성공 → 저장·`from`으로 이동, 처리 중 문구와 양쪽 잠금, 같은 틱 겹침에서 요청 하나, 실패 문구는 폼 에러 자리(알림 하나)·초점 그대로·비밀번호 유지, 안내 지움, 언마운트 취소, 로그인 429는 비밀번호 유지 |
| `AppTopBar` | 체험 계정이면 머리와 숨은 설명이 "체험 계정" |
| 계약 | `npm test`의 대조 테스트 |

## 리스크 / 확인할 것
- 화면은 360·1280px 스크린샷으로 확인한다(로컬 k3d 배포 또는 `npm run dev`).
