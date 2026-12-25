# PLAN: ui-workspace-table-look

SPEC: `docs/041-ui-workspace-table-look/spec.md`. 표시만 바뀐다. data·errors·API, 정렬·필터·초점 규칙은 바뀌지 않는다.

## 변경 파일
| 레이어 | 파일 | 바뀌는 것 |
|---|---|---|
| `src/types/` | `workspace.ts` | `WorkspaceTableRow`의 `createdAtText: string`을 `createdAt: CreatedAtView`로 바꾼다(`{ relative, exact, iso }`). `logo: 'jupyter' \| null`을 더한다 |
| `src/lib/` | `dateFormat.ts` | `formatRelativeTime({ date, now })`(SPEC "만든 시각 칸" 표), `formatLocalDate(date)`(`YYYY-MM-DD`). `createdAtViewOf({ date, now })`가 세 값을 묶는다 |
| | `workspaceTable.ts` | `logoOf(type)`(`notebook` → `'jupyter'`, 나머지 null) |
| `src/hooks/` | `useMinuteClock.ts`(새) | 지금 시각(ms)을 state로 두고 60초마다 바꾼다(effect의 `setInterval`, cleanup에서 해제). 처음 값은 `useState(() => Date.now())` |
| | `useWorkspaceTable.ts` | 행을 만들 때 `createdAtViewOf({ date: ws.createdAt, now })`, `logoOf(ws.type)`. `now`는 `useMinuteClock` |
| `src/styles/` | `tokens.css` | `--color-info-text` `#1f5fae`, `--color-info-bg` `#e6effb` |
| `src/assets/` | `jupyter-logomark.svg`(새) | `jupyter/design`의 `logomark-orangebody-greyplanets.svg`를 바꾸지 않고 복사 |
| `src/components/` | `StatusBadge.tsx`·`.module.css` | 최소 폭 76px·가운데, 상태별 색 클래스(준비·시작·중지 중 `info`, 중지됨 `warn`). 컴포넌트 코드는 그대로(클래스 이름이 상태 이름) |
| | `WorkspaceTable.tsx`·`.module.css` | 상태 칸을 두 줄(배지 / 사유 + ⓘ, "·" 없앰, 실패면 사유 `danger` 색). 이름 칸에 로고 `<img alt="">`(링크 바깥). 만든 시각 칸 `<time dateTime title>`. "동작" 머리 오른쪽 맞춤 |
| | `WorkspaceActions.tsx`·`.module.css` | 주 버튼 글자를 아이콘 SVG + "열기"/"시작"으로, `className`으로 최소 폭 76px. 화면 읽기 이름은 그대로 |
| `e2e/` | 없음 | 버튼 이름·상태 문구가 그대로라 고치지 않는다. 마지막에 `npm run e2e`로 확인한다 |

## 결정
- **지금 시각은 hook 하나가 1분마다 준다**: 상대 시각의 가장 작은 단위가 분이다. 폴링(5초·30초)에 기대면 폴링이 멈춘 동안(처음 불러오기 실패, 탭 숨김) 글자가 멈추고, 렌더 중 `Date.now()`는 같은 행이 렌더마다 달라질 수 있다. 탭이 숨으면 브라우저가 타이머를 늦추지만, 돌아오면 다음 틱에 맞춰진다.
- **로고는 SVG 파일을 `<img>`로**: 공식 파일을 바꾸지 않고 쓰려면 JSX로 옮겨 적지 않는다. 색을 `tokens.css`에 더하지 않아도 된다(색 검사는 `src/`의 `.css`·`.ts`·`.tsx`만 본다). 파일이 4,126바이트로 Vite의 인라인 한도(4,096)를 넘어 `/assets/`의 별도 파일로 내보낸다(nginx `location /assets/`가 이미 있다).
- **로고 여부는 lib가 정한다**: 종류 → 로고는 규칙이라 컴포넌트가 `type`을 보지 않게 `logoOf`로 둔다.
- **사유 색은 행 값으로**: `hint.kind`가 이미 있어 컴포넌트는 `kind === 'failure'`로 클래스만 고른다(표시 분기라 lib로 옮기지 않는다).

## 데이터 변경
- 없음(저장소·URL 형식 그대로).

## 외부 의존성
- 새 패키지 없음. Jupyter 로고 파일(BSD-3, 상표 지침의 "바꾸지 않은 로고로 Jupyter를 가리킴").

## 리스크 / 확인할 것
- 상태 칸이 두 줄이 되면 안내가 있는 행만 높아진다. 360px·1280px에서 겹침이 없는지 `npm run e2e`(layout)로 본다.
- 고정 시각을 기대하는 기존 테스트가 상대 시각으로 바뀌며 날짜에 따라 깨진다: `WorkspaceListPage.test.tsx`(만든 시각 칸), `WorkspaceTable.test.tsx`(행 글자). 페이지 테스트는 폴링·`waitFor`가 실제 타이머를 쓰므로 `vi.useFakeTimers({ toFake: ['Date'] })`와 `vi.setSystemTime`으로 Date만 고정한다. 컴포넌트 테스트는 행 값(`createdAt`)을 직접 넘기므로 시계와 무관하다.
- 038 테스트(`WorkspaceTable.test.tsx`의 "·" `aria-hidden`, `'실패·실행 한도 초과'`)와 037 테스트(`WorkspaceActions.test.tsx`의 `'JupyterLab 열기↗'`)는 이번 SPEC대로 기대값을 바꾼다.
- 상세 머리(`WorkspaceDetailPage`)의 배지·`md` 버튼에도 최소 폭이 걸린다. 브라우저에서 상세 머리도 본다.
