# PLAN: ui-auth-intro

## 변경 파일
- `src/types/`, `src/errors/`, `src/data/`, `src/lib/`, `src/hooks/`, `src/pages/`: 없음.
- `src/components/`:
  - `AuthLayout.tsx`: 브랜드 줄 바로 아래(`showBrand`일 때만)에 소개 `p`를 둔다. 문구는 이 파일의 상수 `SERVICE_INTRO` 하나다. 컴포넌트 주석의 "가입·로그인·첫 화면이 함께 쓴다"를 지금에 맞게 "로그인·가입이 함께 쓴다"로 고친다(첫 화면은 목록 화면으로 바뀌었다).
  - `AuthLayout.module.css`: `.brand` 아래 여백 `--space-5` → `--space-2`, 새 `.intro`(`--text-md`, `--color-text-sub`, 아래 여백 `--space-5`).
  - `AuthLayout.test.tsx`(새): 소개 문장이 브랜드 뒤·제목 앞에 보임, `showBrand={false}`면 없음.
- `e2e/`: 바꾸지 않는다. 가입 폼은 라벨과 버튼 이름으로 찾는다.

## 데이터 변경
- 없음

## 외부 의존성
- 없음

## 설계 선택
| 선택지 | 결정 | 이유 |
|---|---|---|
| 로그인·가입 page에 각각 문장을 둔다 | 하지 않음 | 같은 문장이 두 곳에 생긴다. 두 화면은 이미 `AuthLayout`을 함께 쓴다 |
| 문구를 props로 받는다 | 하지 않음 | 쓰는 화면이 모두 같은 문장이다. 다른 문장이 필요한 화면이 생기면 그때 props로 바꾼다 |
| 소개를 브랜드 줄 대신 제목 아래(폼 바로 위)에 둔다 | 하지 않음 | 제목과 폼 사이에 끼면 폼 시작이 밀리고, 들어올 때 받은 안내(`FormAlert`)와 겹쳐 보인다 |

## 리스크 / 확인할 것
- 360px·높이 640px에서 이메일 입력칸의 아래 끝이 첫 화면 안에 있는지 Playwright로 잰다. 기본 상태는 쉽게 통과하므로 가장 긴 경우(로그인 + 들어올 때 받은 안내, 가입 화면)를 잰다.
