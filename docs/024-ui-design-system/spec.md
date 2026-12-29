# SPEC: ui-design-system

PRD: `docs/024-ui-design-system/prd.md`. 새 화면은 없다. 디자인 값, 공통 컴포넌트, 기존 화면의 바뀌는 모양을 정한다. 화면 상태·사용자 동작·문구는 기존 SPEC(`docs/019`·`020`·`022`·`023`)이 기준이고 바꾸지 않는다.

## 디자인 값
CSS 변수로 한 곳에 둔다. 화면·컴포넌트 CSS와 TSX는 이 변수만 쓰고 색 값(`#…`, `rgb()`·`rgba()`·`hsl()`·`hsla()`, `white` 같은 이름 색)을 직접 적지 않는다. `transparent`, `currentColor`, `inherit`는 색 값이 아니라 허용한다. 예외는 디자인 값 파일 하나다.

### 색
글자 대비는 흰 배경 또는 짝이 되는 배경 기준으로 계산했다(WCAG AA: 본문 4.5:1, 입력칸 테두리 같은 UI 요소 3:1). UI 요소는 흰 배경과 페이지 배경(`--color-bg-soft`) 둘 다에서 3:1 이상이다.

| 변수 | 값 | 쓰임 | 대비 |
|---|---|---|---|
| `--color-brand` | `#0e6b5c` | 주 버튼 배경, 링크, 지금 메뉴, 초점 테두리 | 흰 글자 6.41 |
| `--color-brand-hover` | `#0b5a4d` | 주 버튼 hover | 흰 글자 8.13 |
| `--color-brand-weak` | `#e3f1ec` | 고른 항목·안내 알림 배경 | 브랜드 글자 5.51 |
| `--color-brand-line` | `#bfe0d5` | 고른 항목 테두리 | 장식 |
| `--color-chart` | `#3d8f7f` | 사용량 차트 막대, 비중 막대(053, 장식) | 흰 위 3.86, `--color-bg-soft` 위 3.63, `--color-bg-muted` 위 3.37 |
| `--color-text` | `#17201e` | 본문 | 16.64 |
| `--color-text-sub` | `#636d6a` | 보조 글자(설명, 표 머리, 안내) | 5.35 (`--color-bg-soft` 위 5.02) |
| `--color-text-disabled` | `#9aa19e` | 꺼진 버튼 글자 | 대비 예외(꺼진 요소) |
| `--color-text-on-brand` | `#ffffff` | 주 버튼·위험 버튼(채움) 글자 | 브랜드 위 6.41, 위험 위 6.54 |
| `--color-bg` | `#ffffff` | 카드, 머리글, 입력칸 | |
| `--color-bg-soft` | `#f7f8f6` | 페이지 배경, 표 머리 | |
| `--color-bg-muted` | `#eef0ee` | 삭제 중·알 수 없음 배지 배경, 크기 단계 막대의 빈 칸(042) | |
| `--color-line` | `#e5e7e4` | 카드·구분선 | 장식 |
| `--color-line-strong` | `#808885` | 입력칸·보통 버튼 테두리, 사용량 화면 영역 사이 점선(044) | 흰 위 3.63, `--color-bg-soft` 위 3.41 |
| `--color-ok-text` / `--color-ok-bg` | `#146c4b` / `#e4f5ec` | 실행 중 배지, 복사됨 버튼(053) | 5.67 |
| `--color-info-text` / `--color-info-bg` | `#1f5fae` / `#e6effb` | 준비 중·시작 중·중지 중 배지(041), 안내 글의 핵심 숫자·낱말 강조(글자만 굵게, 044) | 5.48 |
| `--color-warn-text` / `--color-warn-bg` | `#8a5200` / `#fff4df` | 중지됨 배지(041) | 5.86 |
| `--color-danger` / `--color-danger-bg` | `#b3261e` / `#fcebea` | 실패 배지, 에러 글자·알림, 위험 버튼 글자·테두리 | 흰 위 6.54, 배경 위 5.67 |
| `--color-muted-text` | `#5c6461` | 삭제 중·알 수 없음 배지 글자 | `--color-bg-muted` 위 5.31 |
| `--color-level` | `#3d4f9a` | 인스턴스 유형 단계 막대의 채운 칸(042, 052에서 뺐다가 054에서 다시, 장식) | 흰 위 7.54, `--color-bg-soft` 위 7.08, 칩 바탕 `--color-bg-muted` 위 6.59 |
| `--color-limit-text` | `#b93815` | 한도에 닿은 쿼터의 숫자·문장(054) | 흰 위 5.77, `--color-bg-soft` 위 5.42 |
| `--color-limit-bar` | `#e04f16` | 한도에 닿은 쿼터 진행 바의 채움(054) | 흰 위 3.96, `--color-bg-soft` 위 3.72, 바탕 `--color-bg-muted` 위 3.46 |
| `--color-overlay` | `rgb(20 26 24 / 35%)` | 대화상자 뒤 배경 | |

### 그 밖의 값
| 종류 | 변수와 값 |
|---|---|
| 간격 | `--space-1` 4px, `--space-2` 8px, `--space-3` 12px, `--space-4` 16px, `--space-5` 24px, `--space-6` 32px |
| 모서리 | `--radius-sm` 6px(배지, 작은 버튼), `--radius-md` 8px(버튼, 입력칸), `--radius-lg` 12px(카드, 대화상자), `--radius-full` 999px |
| 글자 크기 | `--text-xs` 12px, `--text-sm` 13px, `--text-md` 14px(본문 기본), `--text-lg` 16px, `--text-xl` 20px, `--text-2xl` 24px(페이지 제목) |
| 그림자 | `--shadow-overlay` `0 20px 50px`(대화상자), `--shadow-card` `0 1px 2px`(필요한 카드만). 색은 글자색 계열의 25%·4% 투명도 |
| 초점 | `--focus-ring`: `2px solid var(--color-brand)`, `--focus-ring-offset`: 2px |
| 글꼴 | `--font-sans`: Pretendard Variable → Pretendard → 시스템 글꼴 순서 |
| 고정폭 글꼴 | `--font-mono`: 시스템 고정폭 글꼴(받지 않는다). 접속 URL 값 칸에만(053) |

- 본문 기본 글자 크기는 14px다(지금은 브라우저 기본 16px). 콘솔은 정보가 많아 한 화면에 더 담는다. 입력칸 글자는 16px로 둔다(iOS Safari가 16px 미만 입력칸에 초점이 가면 화면을 확대한다).
- **숫자 폭 맞춤**: 금액, 시간, 시각을 보이는 곳은 `font-variant-numeric: tabular-nums`를 쓴다. 위치는 사용량 합계·표·차트 툴팁, workspace 만든 시각, 만들기 대화상자의 가격이다.

## 글꼴
- Pretendard를 npm 패키지로 넣고, 쓰는 글자 묶음만 내려받는 방식(dynamic subset, woff2)을 쓴다. 빌드 결과에 포함돼 콘솔과 같은 출처에서 받는다.
- 글꼴을 받는 동안에는 시스템 글꼴로 먼저 그리고 받은 뒤 바꾼다(`font-display: swap`). 받지 못해도 시스템 글꼴로 계속 보인다.

## 공통 컴포넌트

### Button
| 속성 | 값 | 기본 |
|---|---|---|
| 종류 | `primary`(채운 브랜드), `secondary`(흰 배경, 진한 테두리), `danger`(흰 배경, 빨간 글자·테두리), `ghost`(테두리 없음), `success`(성공색 글자·테두리·배경, 동작이 끝났음을 잠깐 보인다. 접속 카드의 "복사됨", 053) | `secondary` |
| 크기 | `md`(높이 36px), `sm`(높이 30px) | `md` |
| 가로 채움 | `block`: 부모 폭을 꽉 채운다 | 끔 |
| 그 밖 | 네이티브 `<button>` 속성을 그대로 받는다(`type`, `disabled`, `aria-*`, `onClick` 등). `type` 기본은 `button` | |

- **꺼짐 모양**은 `disabled`와 `aria-disabled="true"`에 똑같이 붙는다. 회색 배경·꺼진 글자, 커서 `not-allowed`. `aria-disabled`를 쓰는 곳(제출 버튼)은 지금처럼 초점이 남는다. 제출 버튼의 처리 중 커서(`progress`)는 없앤다. 처리 중은 문구("…중")로 알린다.
- Button 안에는 `aria-hidden` 요소를 두지 않는다(아래 "사용량 화면의 장식").
- **초점**: 키보드로 왔을 때만 `--focus-ring`을 보인다(`:focus-visible`).
- 버튼은 모두 Button을 쓴다. `SubmitButton`은 동작(처리 중 문구, `aria-disabled` 잠금, 클릭 막기)을 그대로 두고 모양만 Button `primary` `block`으로 그린다(지금처럼 가로를 채운다).

**화면별 종류**
| 위치 | 버튼 | 종류·크기 |
|---|---|---|
| 로그인·가입 | 제출 | `primary` (가로 꽉 채움) |
| 사이드바 계정 | 로그아웃, 내 정보 다시 시도 | `ghost` `sm` |
| 알림(`NoticeBar`) | 닫기 | `ghost` `sm` |
| 목록 | 제목 `--text-2xl`. 카드: 흰 배경, `--radius-lg`, 이름 굵게(길면 줄바꿈, 배지는 첫 줄). 크기·만든 시각은 항목마다 한 줄, 이름 칸 폭 고정(카드끼리 값 위치를 맞춘다), 만든 시각 숫자 폭 맞춤. 실패 사유는 `--color-danger-bg` 상자. 버튼 줄은 구분선 아래 카드 맨 아래에 붙고 버튼은 같은 폭으로 나눈다(같은 줄 카드끼리 높이·버튼 위치가 맞는다). 실행 중 카드는 테두리 `--color-brand-line`과 왼쪽 3px 브랜드 선(보조 표시, 기준은 배지 문구) |
| 목록 | 목록 다시 시도 | `secondary` |
| workspace 카드 | 열기 | `primary` `sm` |
| workspace 카드 | 중지, 시작 | `secondary` `sm` |
| workspace 카드 | 삭제 | `danger` `sm` |
| 만들기 대화상자 | 만들기(제출) | `primary` |
| 만들기 대화상자 | 취소, 크기 다시 시도 | `secondary` |
| 만들기 대화상자 | 닫기(×) | `ghost` `sm` |
| 사용량 | 이전 달, 다음 달, 새로 고침 | `secondary` `iconSm`(아이콘, 044) |
| 사용량 | 다시 시도 | `secondary` |
| 에러 화면(`ErrorBoundary`) | 다시 시도(페이지 새로 고침) | `primary` |

### 상태 배지 (`StatusBadge`)
- 모양: 모서리 `--radius-sm`, 글자 `--text-xs` 굵게, 문구 앞에 표시 하나. 최소 폭 76px, 가운데 맞춤(041). 문구는 지금 그대로다(색만으로 구분하지 않는다).

| 상태 | 색 | 앞 표시 |
|---|---|---|
| 실행 중 | `ok` | 점 |
| 준비 중, 시작 중, 중지 중 | `info`(041) | 도는 표시 |
| 중지됨 | `warn`(041) | 점 |
| 실패 | `danger` | 점 |
| 삭제 중 | `--color-muted-text` + `--color-bg-muted` | 도는 표시 |
| 알 수 없음 | `--color-muted-text` + `--color-bg-muted` | 점 |

- 앞 표시는 장식이라 화면 읽기에서 숨긴다(`aria-hidden`). 읽히는 것은 지금과 같은 문구다.
- 움직임 줄이기(`prefers-reduced-motion: reduce`)면 도는 표시가 멈춘 채 보인다.

### 입력칸 (`TextField`)
- 높이 40px, 테두리 `--color-line-strong`, 모서리 `--radius-md`, 글자 16px. 라벨은 굵게, 안내는 `--color-text-sub` `--text-xs`.
- 초점이면 `--focus-ring`(마우스 클릭에도 보인다. 입력칸은 어디에 쓰는지 보여야 한다).
- 에러(`aria-invalid="true"`)면 테두리와 에러 글자가 `--color-danger`다.
- 읽기 전용(처리 중)이면 배경이 `--color-bg-soft`다.
- 속성과 동작(`aria-describedby`, `readOnly`)은 그대로다.

## 화면별 바뀌는 모양
구조(요소 순서, 카드·대화상자 구성)는 그대로 두고 아래만 바꾼다.

| 화면 | 바뀌는 모양 |
|---|---|
| 공통 | 페이지 배경 `--color-bg-soft`, 본문 14px, Pretendard |
| 로그인·가입 | 가운데 카드(`--radius-lg`, `--color-line` 테두리), 제품 이름 앞에 브랜드 표시(녹색 플라스크 모양 SVG, 장식이라 `aria-hidden`), 제출 버튼 꽉 채움 |
| 머리글 | 흰 배경과 아래 구분선. 제품 이름 앞 브랜드 표시. 지금 화면 링크는 `--color-brand` 글자와 아래 2px 선(글자 굵기도 바꿔 색만으로 구분하지 않는다). 025에서 상단바·사이드바로 바뀌었다(`docs/025-ui-console-layout/spec.md`) |
| 알림(`NoticeBar`) | `info`는 `--color-brand-weak` 배경·`--color-brand-hover` 글자, `error`는 `--color-danger-bg` 배경·`--color-danger` 글자 |
| 목록 | 제목 `--text-2xl`. 카드: 흰 배경, `--radius-lg`, 이름 굵게, 실패 사유 `--color-danger`, 만든 시각 숫자 폭 맞춤 |
| 만들기 대화상자 | `--radius-lg`, `--shadow-overlay`, 뒤 배경 `--color-overlay`. 크기 선택지는 카드 모양 라디오: 고르면 테두리 `--color-brand`, 배경 `--color-brand-weak`. 선택지 안은 이름(위)·사양(아래)을 왼쪽, 가격(굵게)을 오른쪽 끝에 두어 선택지끼리 위치를 맞춘다. 과금 안내는 `--color-bg-soft` 상자, 취소·만들기 줄은 위에 구분선 |
| 사용량 | 달 제목 24px. 합계 카드 숫자 크게(24px)·숫자 폭 맞춤, 금액은 `--color-brand`. 차트는 흰 카드 안: 막대 `--color-brand`, 격자선 `--color-line`, 막대 hover 배경 `--color-brand-weak`(색은 recharts props가 아니라 CSS로). 표는 흰 카드 모양, 머리 `--color-bg-muted`(페이지 배경 `bg-soft`와 구분), 이름 굵게, 400px 이하에서 칸 여백 줄임 |

**사용량 화면의 장식**: 사용량 화면(달 이동 줄, 합계, 표, 버튼)에는 `aria-hidden` 장식을 더하지 않는다. 기존 테스트(`UsagePage.test.tsx`)가 `aria-hidden` 요소로 차트가 그려졌는지 판단한다. 머리글의 브랜드 표시는 사용량 page 밖(레이아웃)이라 해당하지 않는다.

## 에러 케이스
새 에러가 없다. `ErrorCode`를 더하지 않는다.

| 상황 | 처리 |
|---|---|
| 글꼴을 받지 못함(네트워크 실패) | 시스템 글꼴로 보인다. 알림 없음 |
| CSS 변수가 정의되지 않은 이름(오타) | 개발 중 실수다. 색을 직접 적은 곳은 검사 테스트(PLAN)가 막고, 변수 이름 오타는 화면 확인으로 찾는다 |

## 반응형·접근성
- 360px 폭과 데스크톱에서 지금처럼 깨지지 않는다. 머리글 줄바꿈 규칙(`docs/023-ui-usage/spec.md` "공통 머리글 수정")은 그대로다. 이 규칙은 025의 좁은 화면 규칙으로 바뀌었다.
- 글자 대비는 위 색 표대로 WCAG AA 이상이다.
- 키보드 초점은 모든 버튼·입력칸·링크에서 보인다.
- 움직임 줄이기 설정이면 배지 애니메이션이 멈춘다.

## 의존 리소스
- `pretendard`(npm, SIL Open Font License 1.1). 빌드에 포함한다.
- 차트는 지금처럼 recharts다. 색만 디자인 값으로 바꾼다.

## 다른 기능에 넘기는 규칙
- 새 화면·컴포넌트 CSS는 디자인 값 변수만 쓴다. 새 색이 필요하면 디자인 값 파일에 더하고 대비를 이 표처럼 확인한다.
- 버튼은 Button을 쓴다. Modal·Toast·Table은 처음 쓰는 기능이 이 값으로 만든다.

## 확인 필요
- 없음
