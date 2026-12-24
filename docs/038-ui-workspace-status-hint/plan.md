# PLAN: ui-workspace-status-hint

SPEC: `docs/038-ui-workspace-status-hint/spec.md`. 목록 표의 행 모양과 새 공통 컴포넌트(ⓘ 풍선)만 바뀐다. data·errors와 상세 화면은 바뀌지 않는다.

## 변경 파일
| 레이어 | 파일 | 바뀌는 것 |
|---|---|---|
| `src/types/` | `workspace.ts` | `WorkspaceTableRow`의 `failureText`·`idleStopped`를 `hint: TableStatusHint \| null` 하나로 바꾼다. `TableStatusHint`는 `{ kind: 'failure'; short: string; text: string } \| { kind: 'idle' }`(자동 중지 문구는 화면 상수라 kind만 넘긴다). `WorkspaceDetailView`는 그대로 |
| `src/lib/` | `workspaceStatus.ts` | `FAILURE_SHORT_LABELS`(문장 표와 같은 키)와 `failureShortLabel(reason)`, 행의 안내를 정하는 `tableStatusHintOf(ws)`(실패 → failure, `isIdleStopped` → idle, 그 밖 null). 기존 `failureTextOf`·`isIdleStopped`는 상세가 그대로 쓴다 |
| `src/hooks/` | `useWorkspaceTable.ts` | 행을 만들 때 `hint: tableStatusHintOf(ws)` |
| `src/components/` | `InfoTip.tsx`·`InfoTip.module.css`(새 파일) | 누르면 여는 설명 풍선(toggletip). props: `label`(버튼 이름), `text`, `onRemovedWithFocus?`(초점을 가진 채 언마운트될 때). 버튼은 `Button` `ghost` `iconSm` + 원 i SVG. 늘 그리는 `role="status"` 영역(id를 두고 버튼의 `aria-controls`가 열렸을 때 이것을 가리킨다) 안에, 문장이 채워진 뒤에만 풍선(`position: fixed`)을 그린다. 위치는 풍선이 그려진 뒤(문장이 들어간 높이로) 재고, 문장이 바뀌면 다시 잰다. Esc는 열린 동안만 `window` capture 단계에서 받아 `stopPropagation`. 그 밖의 닫힘은 SPEC "화면 상태" |
| | `WorkspaceTable.tsx`·`WorkspaceTable.module.css` | 이름 칸에서 실패·자동 중지 줄과 `.failure`·`.idle`을 뺀다. 상태 칸에 배지 + `aria-hidden` "·" + 짧은 사유 + `InfoTip`(한 줄, `nowrap`). 자동 중지 짧은 사유·문장 상수. 행 컴포넌트가 `onRemovedWithFocus`로 받은 표시를 ref에 두고, 안내가 사라진 렌더의 layout effect에서 이름 링크로 초점을 옮긴다 |
| 테스트 | `workspaceStatus.test.ts`, `InfoTip.test.tsx`(새 파일), `WorkspaceTable.test.tsx`, `WorkspaceListPage.test.tsx`(행 모양은 이 화면 테스트가 본다. hook 테스트 파일은 따로 없다) | 짧은 사유 표·키 일치·8자 이내, 행 안내 판정, 풍선 열기·닫기·Esc(초점 무관)·바깥·Tab·읽어 주기 영역, 위치(채운 뒤 높이로), 상태 칸 글자, ⓘ가 사라질 때 초점 |
| `e2e/` | `layout.spec.ts` | 목록 단계: 행 겹침 검사(`measureTableRows`, 닫힌 채. ⓘ 버튼·아이콘이 상태 칸 안인지도 여기서 본다) 뒤 실패 행 ⓘ를 열고 풍선 상자만 따로 재 화면 안인지(`findEscapes`). 열린 뒤에는 `measureTableRows`를 다시 부르지 않는다(풍선 글자가 칸 밖으로 잡힌다). 상세 단계는 그대로. 상자 재기는 Playwright `boundingBox()` |

## 결정
| 결정 | 이유 | 버린 대안 |
|---|---|---|
| ⓘ 풍선은 새 컴포넌트 `InfoTip`이고 `ActionMenu`와 코드를 나누지 않는다 | 둘은 역할(ARIA)·초점·정렬이 다르다. 메뉴는 초점을 항목으로 옮기고 오른쪽 끝을 맞추며, 풍선은 초점을 버튼에 두고 왼쪽 끝을 맞춘다. 겹치는 것은 바깥 누르기·스크롤·크기 변경 닫기(약 20줄)뿐이다 | 공통 위치·닫힘 hook으로 뽑기(방금 리뷰를 마친 `ActionMenu`를 다시 흔든다. 세 번째 풍선이 생기면 그때 뽑는다) |
| 행 안내는 `kind`로 넘기고 자동 중지 문구는 표 컴포넌트 상수 | 036 규칙(자동 중지 문구는 화면 쪽, lib는 보일지만) | 짧은 사유·문장을 모두 lib에(036과 어긋난다) |
| ⓘ가 사라질 때 초점은 행 컴포넌트가 옮긴다 | 행이 이름 링크 ref를 이미 갖고 있다. `useWorkspaceTable`의 blur 기록은 "행은 남고 요소만 사라짐"을 구분하지 못한다(SPEC 리뷰) | 화면 hook에서 `document.activeElement`가 body인지로만 판단(빈 곳을 누른 유저의 초점까지 옮긴다) |
| 초점을 가졌는지는 `InfoTip` 언마운트 때 판정한다 | layout effect 정리 시점에는 버튼이 아직 문서에 붙어 있어 `document.activeElement === 버튼`으로 정확히 안다. 그 뒤 행의 layout effect가 이름 링크로 옮긴다. 행 전체가 지워질 때는 행 effect가 없어 026 규칙(목록 제목)이 맡는다 | focus·blur로 기록하고 지워지며 나는 blur를 `isConnected`로 가르기(떼기 직전 blur에서는 붙어 있어 갈리지 않는다, PLAN 리뷰) |
| 다시 열 때 읽어 주기는 다음 틱에 채우기 | 같은 문장을 그대로 다시 넣으면 읽지 않는 화면 읽기 프로그램이 있다. 열 때만 `setTimeout(0)`으로 채우고 닫히거나 언마운트되면 취소한다. 열린 동안 폴링으로 문장이 바뀌면 비우지 않고 바로 바꾼다. 문장이 들어오기 전에는 풍선을 그리지 않아 빈 상자가 깜빡이지 않는다 | 늘 채워 두고 숨기기(닫힌 풍선 문장까지 읽힌다) |

## 데이터 변경
- 없음(`localStorage` 형식 그대로). API·계약 예시 그대로.
- 참고한 DB 규칙 파일: 없음.

## 외부 의존성
- 없음. 아이콘은 SVG를 직접 둔다.

## 리스크 / 확인할 것
- **ⓘ가 사라질 때 초점**: 언마운트 판정이라 브라우저 차이는 적지만, 실제 브라우저 셋(Playwright Chromium·WebKit·Firefox)에서 폴링으로 ⓘ가 사라질 때 초점이 이름 링크로 가는지 한 번 본다. StrictMode의 개발용 두 번 실행(정리 → 다시 실행)에서는 초점이 버튼에 없어 판정이 일어나지 않는다.
- **풍선 위치**: 360px에서 오른쪽 맞춤, 아래가 모자랄 때 위로. jsdom은 상자가 0이라 위치 계산은 `getBoundingClientRect`를 흉내 내 테스트하고, 실제 화면은 E2E와 스크린샷으로 본다.
- **`memo` 행**: 행은 `memo`다. `hint`가 객체라 폴링마다 새로 만들면 다시 그린다. 지금도 행 객체를 새로 만들므로 같다(성능 변화 없음).
- **상태 열 폭**: "실패 · 실행 한도 초과 ⓘ"가 가장 길다. 1280px에서 열이 넓어져 다른 열이 좁아지는지 스크린샷으로 본다.
