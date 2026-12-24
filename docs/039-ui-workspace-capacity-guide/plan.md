# PLAN: ui-workspace-capacity-guide

SPEC: `docs/039-ui-workspace-capacity-guide/spec.md`. 목록 화면에 읽기 전용 카드 하나와, 상단바 CSS 한 곳만 바뀐다. data·errors·types의 API 모양과 다른 화면은 바뀌지 않는다.

## 변경 파일
| 레이어 | 파일 | 바뀌는 것 |
|---|---|---|
| `src/lib/` | `workspaceCapacity.ts`(새 파일) | 순수 함수. `remainingCapacity(quota)` → 남은 CPU·메모리(0에서 자름). `capacityBySize(remaining, sizes)` → 크기 순서대로 `{ size, count: number \| null }`(null = 제한 없음, 0으로 나누지 않음). `capacityGuideView({ quota, sizes, total, summary })` → 카드가 그릴 글자 묶음(요약 줄, 실행 여유 줄 또는 안내 한 줄, 보조 줄). 글자는 SPEC 표 그대로 여기서 만든다 |
| | `workspaceSummary.ts` | 사이드바의 `runningText`를 `summaryRunningText(summary)`로 옮긴다(사이드바와 카드가 같은 글자) |
| `src/hooks/` | `useWorkspaceTable.ts` | `useQuotaContext`·`useWorkspaceSizesContext`를 더 읽고, 이미 읽는 목록·단가로 `summarizeWorkspaces`를 불러 `guide: CapacityGuideView`를 돌려준다(`useMemo`) |
| `src/components/` | `WorkspaceCapacityGuide.tsx`·`.module.css`(새 파일) | `guide`를 받아 그리기만 한다. `section` + `aria-labelledby` + `h2` "알아 두기", 요약 줄, 실행 여유 줄과 보조 줄, 규칙 `ul`(문구 상수는 이 파일. 036처럼 규칙 문구는 화면 쪽). 구분자 "·"는 `aria-hidden` span, 항목은 `white-space: nowrap`인 span이라 항목 사이에서만 줄바꿈 |
| `src/pages/` | `WorkspaceListPage.tsx`·`.module.css` | `ready`일 때 페이지 마지막에 카드를 그린다(빈 목록·필터 결과 없음 포함). 위 간격 16px |
| `src/components/` | `AppSidebar.tsx` | `runningText` 대신 lib의 `summaryRunningText` |
| | `AppTopBar.module.css` | `.name`을 768px 미만에서 시각적으로만 숨긴다(같은 파일 72줄의 숨김 규칙과 같은 방식), 768px 이상에서 되돌린다 |
| 테스트 | `workspaceCapacity.test.ts`(새 파일), `workspaceSummary.test.ts`, `WorkspaceCapacityGuide.test.tsx`(새 파일), `WorkspaceListPage.test.tsx`(`tree()`에 `QuotaContext`·`WorkspaceSizesContext` 제공자를 더한다. 없으면 두 hook이 예외를 던져 기존 테스트가 모두 깨진다. 기본값은 `ready` 쿼터와 크기 목록) | SPEC 예(기본 한도에 small 하나 → 3·1·0), 0에서 자르기(`used > limit`), 한도 0, 요청 0인 크기("제한 없음"), 모두 0개 문장, 쿼터 상태 넷 × 크기 있음·없음, 요약 줄(실행 없음·단가 모름·개수 한도 닿음), 목록 화면에서 빈 목록·필터 결과 없음에도 카드, 불러오는 중·실패에는 없음 |
| `e2e/` | `layout.spec.ts` | 360px·1280px 목록 단계에서 카드 제목이 보이는지 확인(페이지 넘침은 기존 `findPageOverflow`가 카드까지 잰다) |

## 결정
| 결정 | 이유 | 버린 대안 |
|---|---|---|
| 글자 조립을 lib 순수 함수(`capacityGuideView`)에 둔다 | 쿼터 상태 4 × 크기 유무 × 경계값 조합이 많아 렌더 없이 표로 테스트한다. 컴포넌트는 그리기만 한다(`quotaCard`와 같은 방식) | 컴포넌트 안에서 계산(조합 테스트가 렌더 테스트가 된다) |
| 카드 데이터는 `useWorkspaceTable`이 만든다 | 목록 화면 hook이 이미 목록·단가 Context를 읽고 page는 hook 하나만 부른다(고유 모듈 규칙) | 카드 컴포넌트가 Context를 직접 읽기(사이드바·표는 props로 받는다, 테스트에 제공자 넷이 필요) |
| 요약은 `summarizeWorkspaces`를 한 번 더 부르고, 글자는 사이드바와 같은 lib 함수 | 레이아웃의 `summary`는 사이드바 props로만 내려가고 Context가 없다. 같은 순수 함수라 값이 같고, 목록 10개라 비용이 없다 | 레이아웃 summary를 Context로 내리기(Context 하나를 더 만든다) |
| 규칙 문구는 컴포넌트 상수 | 036 규칙(안내 문구는 화면 쪽). 바뀌는 값이 없다 | lib에 두기 |

## 데이터 변경
- 없음(`localStorage` 형식·API·계약 예시 그대로).
- 참고한 DB 규칙 파일: 없음.

## 외부 의존성
- 없음.

## 리스크 / 확인할 것
- **크기 순서**: `WorkspaceSizesContext`는 `Map`이고 API 순서대로 넣는다(`useWorkspaceSizes`). `Map`은 넣은 순서를 지키므로 `values()` 순서가 API 순서다.
- **쿼터와 목록의 시차**: 쿼터는 목록과 따로 불러 잠깐 어긋날 수 있다(029). 요약 줄의 "실행 중"(목록)과 실행 여유(쿼터)가 몇 초 안 맞을 수 있다. 사이드바도 같아 받아들인다.
- **360px 줄바꿈**: 요약 줄이 가장 길다("Workspace 10 / 10개 · 실행 중 10개 · 시간당 12,000원 · 더 만들려면 …"). 항목 단위로 줄바꿈되는지 스크린샷으로 본다.
- **상단바 이름 숨김**: 숨긴 글자가 `flex: 1` 자리를 차지하지 않아 금액·계정 메뉴가 그대로 오른쪽에 붙는지 본다(`.brand`가 `flex: 1`이라 자리는 유지된다).
