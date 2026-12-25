# PLAN: ui-workspace-create

## 설계 결정
| 결정 | 근거 | 버린 대안 |
|---|---|---|
| **대화상자는 별도 page**(`pages/WorkspaceCreatePage.tsx`)다. 이 page가 `useWorkspaceCreate` 하나를 부르고, 목록 page는 열림 여부(`useState`)만 들고 열릴 때 마운트한다 | page마다 hook 하나라는 스택 규칙을 지킨다. 닫으면 언마운트되므로 "열 때마다 처음 상태", "닫으면 기다리기 취소", "늦은 응답은 버린다"(SPEC)가 hook의 cleanup만으로 지켜진다(2026-12-22 결정) | 목록 page가 hook 둘을 부름: 규칙 예외이고, 다시 열 때 초기화·취소를 직접 해야 한다. `useWorkspaceList`에 합침: 이미 큰 hook이 더 커진다 |
| **대화상자 상태는 순수 reducer 하나**(`lib/workspaceCreateReducer.ts`)에 둔다. 크기 불러오기 상태, 입력값, 선택한 크기, 이름 칸 에러, 대화상자 에러, 처리 중, 초점 요청이 한 상태다 | SPEC "화면 상태" 표의 전이를 hook 없이 테스트한다(`authFormReducer`·`workspaceListReducer`와 같은 방식) | 값마다 `useState`: 크기 실패와 만들기 실패가 같은 알림 영역을 쓰는 규칙이 흩어진다 |
| **`useAuthForm`을 일반화하지 않는다**. 같은 방식(연타는 ref, 취소는 `AbortController`, 초점은 reducer의 요청)만 따라 쓴다 | `useAuthForm`은 필드가 `AuthField`로 고정이고, 크기 불러오기·라디오·결과를 모를 때 목록 다시 읽기가 없다. 일반화하면 가입·로그인 코드와 테스트를 함께 고쳐야 하는데 얻는 것은 hook 하나의 몇십 줄이다(`console/CLAUDE.md` `useAuthForm` 행의 "일반화를 먼저 검토한다"를 검토한 결과) | `useForm<Field>` 제네릭: 두 폼의 공통 부분이 제출 흐름뿐이라 설정 객체가 커진다 |
| **목록 다시 읽기는 `useWorkspaceList`에 `reload()`를 더해** 목록 page가 대화상자 page에 콜백으로 넘긴다 | 안에 이미 있는 `refresh`(진행 중 요청 취소, 예약 지우기, 다음 주기 다시 계산)를 그대로 연다. 만든 뒤 5초 폴링이 이어진다(020 넘김 규칙) | 대화상자가 목록을 직접 부름: 목록 상태가 둘이 된다 |
| **"결과를 모름"은 hook이 판단해 콜백 하나로 알린다**. `useWorkspaceCreate({ onCreated, onResultUnknown })`. 201이면 `onCreated`(page가 닫고 목록 다시 읽기), 네트워크·`UNKNOWN_ERROR`·처리 중 닫기면 `onResultUnknown`(목록 다시 읽기) | 어떤 실패가 결과를 모르는지는 흐름 규칙이라 hook이 갖는다. page는 콜백을 잇기만 한다 | page가 에러 code를 보고 판단: page에 규칙이 들어간다 |
| **처리 중 닫기는 hook의 cleanup에서** 처리한다: 언마운트 때 요청이 진행 중이었으면 abort하고 `onResultUnknown`을 부른다. 201이면 연타 ref와 진행 중 표시를 먼저 풀고 `onCreated`를 부른다(닫기로 cleanup이 돌 때 성공한 요청을 "결과 모름"으로 다시 보지 않게) | 닫는 길(취소 버튼, Esc, 닫기 버튼)이 모두 언마운트로 모인다. 콜백은 ref로 들고 있어 cleanup에서 최신 값을 부른다 | 닫기 핸들러마다 처리: 빠뜨리기 쉽다 |
| **`<dialog>` 조작은 표시 component**(`components/WorkspaceCreateDialog.tsx`)가 한다. 마운트 때 `open`이 아니면 `showModal()`. `cancel` 이벤트(Esc)는 `preventDefault` 뒤 `cancelable`과 상관없이 `onClose`로 올린다. 브라우저가 직접 닫는 경우(Chrome은 Esc를 거듭 누르면 취소할 수 없는 `cancel`을 보낸다)에 대비해 `close` 이벤트에서도 `onClose`를 부른다 | 열림·닫힘은 UI 지역 동작이라 component 몫이다. Esc로 브라우저가 직접 닫으면 React가 모르는 채 DOM만 닫히므로, 닫기는 언제나 page의 상태 변경(언마운트)으로 한다 | 브라우저가 닫게 두고 `close` 이벤트를 받음: 언마운트 전에 닫힌 `<dialog>`가 잠깐 남고 두 경로를 맞춰야 한다 |
| **초점은 직접 옮긴다**(SPEC "초점은 직접 옮긴다"). 열 때 이름 칸은 reducer의 초점 요청으로, 닫을 때 만들기 버튼은 목록 page가 ref로 준다 | 버튼 ref는 목록 page에 있다. 언마운트 뒤에 줘야 `<dialog>`의 inert가 풀린 뒤라 초점이 들어간다. 그래서 `creating`이 true → false로 바뀐 뒤의 `useEffect`에서 준다(이전 값을 ref로 비교해 첫 렌더에는 옮기지 않는다). 열 때의 이름 칸 초점은 자식 component의 `showModal` effect가 부모 page(hook)의 초점 effect보다 먼저 도는 순서에 기댄다(React는 자식 effect를 먼저 돌린다) | `<dialog>` 자동 복귀: Safari·DOM 제거에서 실패한다 |
| **크기 형식 바꾸기는 순수 함수**(`lib/workspaceSizeFormat.ts`)다 | SPEC "표시 데이터"의 형식 규칙(GiB·MiB 경계, 반올림, 쉼표)을 표의 예로 테스트한다 | component 안에서 계산: 테스트가 렌더에 묶인다 |
| **응답 모양은 repository가 좁힌다**: 크기 목록의 정수 필드가 정수가 아니거나 음수, `items`가 빔, `default_size`가 `items`에 없으면 `UNKNOWN_ERROR` | SPEC 에러 케이스. 기존 `workspaceRepository`와 같은 방식이다 | 화면에서 검사: 레이어 규칙 위반 |

## 변경 파일

### `src/types/`
| 파일 | 변경 |
|---|---|
| `workspace.ts` | `WorkspaceSizeOption`(`size`, `cpuMillicores`, `memoryBytes`, `storageBytes`, `pricePerHour`), `WorkspaceSizeList`(`items`, `defaultSize`) 추가. `size`는 서버 값 그대로 `string` |

### `src/errors/`
| 파일 | 변경 |
|---|---|
| `AppError.ts` | 서버 code `WORKSPACE_INVALID_NAME`, `WORKSPACE_NAME_DUPLICATED`, `WORKSPACE_NAME_DELETING`, `WORKSPACE_LIMIT_EXCEEDED`, `TENANT_NOT_READY`를 `ErrorCode`와 `SERVER_ERRORS`에, 콘솔 전용 `WORKSPACE_NAME_REQUIRED`를 `ErrorCode`에 추가. 문구는 SPEC "에러 케이스" |

### `src/data/`
| 파일 | 변경 |
|---|---|
| `workspaceRepository.ts` | `listWorkspaceSizes({ token, signal })`: `GET /workspace-sizes`, 응답을 좁혀 `WorkspaceSizeList`로. `createWorkspace({ token, name, size, signal })`: `POST /workspaces` body `{name, type: 'notebook', size}`, `readBody: false` |

### `src/lib/`
| 파일 | 변경 |
|---|---|
| `workspaceSizeFormat.ts` (새) | `formatCpu(millicores)`, `formatBytes(bytes)`, `formatPricePerHour(price)` |
| `workspaceCreateReducer.ts` (새) | 상태·동작·처음 상태, `findNameError(name)`(빈 값·공백뿐만), `isNameError(code)`(이름 칸에 보일 서버 code 셋). 동작: `sizesLoading`, `sizesLoaded`, `sizesFailed`, `editName`, `selectSize`, `nameInvalid`, `submit`, `failed`, `succeeded`. 처리 중의 `editName`·`selectSize`는 무시한다. 크기 상태는 `loading`·`failed`·`ready`(선택지와 선택한 크기를 함께 가진다)의 구분 합으로 두어, 크기가 준비되지 않았을 때 `submit`이 타입으로 막히게 한다 |

### `src/hooks/`
| 파일 | 변경 |
|---|---|
| `useWorkspaceCreate.ts` (새) | 마운트 때 크기 목록을 부르고 `retrySizes`로 다시 부른다. `submit`은 크기가 준비되지 않았거나 처리 중이면 무시하고, ref로 연타를 막고 `createWorkspace`를 부른다. 요청마다 세션이 없으면 `useAuthFailure`로 보낸다(`useWorkspaceList`의 `beginAction`과 같다). 401은 `useAuthFailure`가 먼저 받는다. 결과에 따라 `onCreated`·`onResultUnknown`(위 "설계 결정"). 언마운트 때 모든 요청을 abort하고, 만들기가 진행 중이었으면 `onResultUnknown`. 이름 칸 ref와 초점 effect를 둔다 |
| `useWorkspaceList.ts` | `reload(): void`를 핸들에 추가. 안의 `refresh`를 부른다. 처음 불러오기가 끝나지 않았으면 무시한다(만들기 버튼이 그 뒤에만 보이므로 정상 흐름에서는 나지 않는다). 동작(중지 등)이 성공 뒤 목록을 기다리는 중에 `reload`가 오면 그 기다림이 취소돼 처리 중이 새 목록보다 먼저 풀린다. 탭 다시 보임의 refresh와 같은 성질이라 받아들인다 |

### `src/components/`
| 파일 | 변경 |
|---|---|
| `WorkspaceCreateDialog.tsx` (새) + `.module.css` | `<dialog>`(위 "설계 결정"), 제목, 닫기 버튼, 알림 영역(`NoticeBar`, 항상 그림. 크기 불러오기 실패·대화상자 에러 문구), 크기 자리의 "불러오는 중…"·"크기 다시 시도" 버튼, 이름 칸(`TextField`), 크기 `<fieldset>`과 라디오(사양·가격 문구), 과금 안내, 취소·만들기 버튼. 360px에서 화면 폭 - 32px |
| `TextField.tsx` | `type`에 `'text'` 추가, 선택 props `autoCapitalize`·`autoCorrect`·`spellCheck`. 기존 호출부는 바꾸지 않는다 |
| `SubmitButton.tsx` | 선택 prop `locked`(문구는 그대로, `aria-disabled`로 잠금) 추가. 크기를 불러오는 중·실패일 때 쓴다. 기존 호출부는 바꾸지 않는다 |

### `src/pages/`
| 파일 | 변경 |
|---|---|
| `WorkspaceCreatePage.tsx` (새) | `useWorkspaceCreate`를 부르고 결과를 `WorkspaceCreateDialog`에 넘긴다. props `onClose`, `onCreated`, `onResultUnknown` |
| `WorkspaceListPage.tsx` + `.module.css` | 제목 옆 만들기 버튼(`load === 'ready'`일 때만), `creating` 상태, `{creating && <WorkspaceCreatePage …/>}`, 닫힌 뒤 만들기 버튼에 초점, 빈 목록 문구 변경. `onCreated`는 닫고 `reload`, `onResultUnknown`은 `reload` |

### `src/App.tsx`
- 바꾸지 않는다(새 경로 없음).

### 테스트
| 파일 | 확인하는 것 |
|---|---|
| `lib/workspaceSizeFormat.test.ts` | SPEC "표시 데이터" 예(0.5·2 vCPU, 512 MiB, 1·1.5 GiB, 반올림, `.0` 빼기, 1,200원) |
| `lib/workspaceCreateReducer.test.ts` | 화면 상태 표의 전이, 빈 값·공백뿐 검증, 이름 칸·대화상자 에러 나누기, 이름 고치면 이름 칸 에러만 지움, 처리 중 입력 무시, 크기 실패 뒤에도 이름 유지 |
| `data/workspaceRepository.test.ts` | 크기 목록 좁히기(정상, 정수 아님, 빈 `items`, `default_size` 없음), 생성 body와 `readBody: false` |
| `errors/AppError.test.ts` | 새 서버 code 5개가 `errorDetailFromCode`로 바뀌고 `invalid_parameter`는 `UNKNOWN_ERROR` |
| `hooks/useWorkspaceCreate.test.ts` | 마운트 때 크기 요청, 다시 시도, 크기 준비 전 `submit` 무시, 연타에 요청 하나, 201 → `onCreated` 뒤 언마운트해도 `onResultUnknown` 없음, 이름 에러·`TENANT_NOT_READY`·`WORKSPACE_LIMIT_EXCEEDED` → 콜백 없음, 네트워크·500 → `onResultUnknown`, 401·세션 없음 → 로그인 이동, 처리 중 언마운트 → abort와 `onResultUnknown`, 늦은 크기 응답 무시 |
| `hooks/useWorkspaceList.test.ts` | `reload`가 바로 요청하고 진행 중 요청을 취소한다 |
| `pages/WorkspaceListPage.test.tsx` | 만들기 버튼 보이는 조건, 대화상자 열고 만들면 닫히고 목록 다시 요청, 닫으면 만들기 버튼에 초점(첫 렌더에는 옮기지 않음), 빈 목록 새 문구(기존 테스트의 옛 문구를 고친다) |
| `App.test.tsx` | 빈 목록 문구를 새 문구로 고친다. `workspaceRepository` mock에 새 함수 둘을 넣는다 |
| `pages/WorkspaceCreatePage.test.tsx` | 크기 선택지·가격 문구·과금 안내, 처음 선택 `default_size`, 열면 이름 칸 초점, 이름 칸 에러와 그때 이름 칸 초점, 대화상자 에러 위치, 만드는 중("만드는 중…", 이름 칸 `readOnly`, 라디오·버튼 `aria-disabled`, 라디오 변경 무시), 크기 불러오기 실패(알림 문구, 다시 시도, 만들기 잠금), Esc(`cancel` 이벤트)·취소·닫기 버튼으로 닫기 |

### 문서
| 파일 | 변경 |
|---|---|
| `README.md` | 화면 표의 `/` 설명에 만들기 대화상자 |
| `console/CLAUDE.md` 고유 모듈 | `workspaceRepository`(크기 목록·생성), `useWorkspaceList`(`reload`), 새 행 `useWorkspaceCreate`·`WorkspaceCreatePage`(대화상자는 별도 page로 마운트) |
| `docs/design-notes.md` | 대화상자를 별도 page로 마운트한 이유, 처리 중 닫기 허용과 결과를 모를 때 목록 다시 읽기, 초점 직접 옮기기. "한눈에 보기" |
| `docs/roadmap.md` | `ui-workspace-create` 체크, 현재 상태, 다음 `ui-usage` |

## 데이터 변경
- 없음. 브라우저 저장소에 새로 쓰는 값이 없다.

## 외부 의존성
- 백엔드 API 2개(`GET /workspace-sizes`, `POST /workspaces`). 바꾸지 않는다. 크기 목록 API는 PR #28이 머지돼야 한다.
- 새 패키지 없음. `<dialog>`의 `showModal`을 쓴다.

## 리스크 / 확인할 것
- **jsdom의 `<dialog>`**: jsdom 31.0.1에는 `showModal`·`close`가 없다(`open` getter만 있다, 리뷰에서 `node_modules`로 확인). `src/test/setup.ts`에 최소 대체(`open` 속성 켜기·끄기)를 두고, 이미 `open`인데 `showModal`을 부르면 브라우저처럼 `InvalidStateError`를 던지게 한다(StrictMode 대비 처리가 빠지면 테스트가 잡는다). 모달의 inert·Esc·초점 이동·바깥 클릭은 jsdom이 흉내 내지 않으므로 Esc는 `cancel` 이벤트를 직접 보내 확인하고, 나머지는 브라우저에서 본다.
- **StrictMode의 effect 두 번 실행**: 개발 모드에서 마운트가 두 번 일어나 `showModal`이 이미 열린 `<dialog>`에 다시 불리면 예외가 난다. `open`이면 부르지 않는다. 첫 크기 요청이 하나 취소되는 것은 정상이다. cleanup의 `onResultUnknown`은 만들기가 진행 중일 때만 부르므로 마운트 반복에서 불리지 않는다.
- **열고 닫을 때 초점**: 열면 이름 칸(닫기 버튼이 아님)에, 닫으면 만들기 버튼에 초점이 가는지 Chrome·Safari에서 확인한다. 열 때는 effect 순서에 기대므로 jsdom 테스트만으로는 부족하다. 바깥 클릭으로 닫히지 않는 것도 여기서 본다.
- **브라우저 확인**: k3d에서 만들기 → 준비 중 → 실행 중 → 열기, 중복 이름·잘못된 이름 에러, 처리 중 닫기(DevTools Network 느리게), 360px 레이아웃.
