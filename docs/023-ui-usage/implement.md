# IMPLEMENT: ui-usage

## 진행 기록
- ▶ 1단계 (순차) T1 시작 — 다른 작업이 쓸 사용량 응답 모델을 먼저 정한다.
- ✔ T1 완료 — `types/usage.ts`(`UsageMonth`, `UsageAmount`, `UsageDay`, `UsageWorkspace`, `UsageReport`). 타입만이라 테스트 파일은 없다. 552개 통과. 리뷰: 지적 없음.
- ■ 1단계 완료 — 다음: 2단계 T2 (lib 순수 로직)
- ▶ 2단계 (순차) T2 시작 — 달 계산, 표시 형식, 화면 상태 reducer.
- ✔ T2 완료 — `lib/usageMonth.ts`(형식 검사, 날짜 수, 이동, 비교, UTC 이번 달, repository용 `formatDateInMonth`·`dayInMonth`), `lib/usageFormat.ts`(금액은 정수 부분만 `BigInt` + `Intl`, 시간 분 내림, 날짜·기간·툴팁·축 눈금, `hasUsage`), `lib/usageReducer.ts`(요청 키, 키가 다른 결과 무시, `selectUsageView`, `visibleMonthOf`). 테스트 89개 추가(641개 통과). 리뷰 반영: 실패 때 보일 달을 `visibleMonthOf(state)`로, PLAN·TASK의 함수 이름을 코드에 맞춤.
- ■ 2단계 완료 — 다음: 3단계 T3, T5 (API 호출, components)
- ▶ 3단계 (병렬) T3 시작 — 사용량 API 호출과 응답 검사.
- ✔ T3 완료 — `data/usageRepository.ts`의 `getUsage`(달이 null이면 쿼리 없음, SPEC "응답 검사" 표 전부와 요청·응답 달 비교, 틀리면 전체 `UNKNOWN_ERROR`, 더 있는 필드 무시). 테스트 31개 추가(672개 통과). 리뷰 반영: 네트워크 에러도 그대로 넘기는 테스트. 응답 좁히기 도우미 3개(`asRecord` 등)는 `workspaceRepository`와 같은 비공개 사본이다. 세 번째 repository가 쓰게 되면 `data/`의 공통 모듈로 뺀다.

## spec과 달라진 점
- 없음

## 완료 체크리스트
- [ ] `npm run lint`, `npm run format` 통과
- [ ] 레이어 규칙(Page → Hook → Lib / Data)과 `ErrorCode` 에러 표현 준수
- [ ] spec의 화면 상태·에러 케이스를 브라우저에서 확인(T7)
- [ ] `npm run typecheck`, `npm test`, `npm run build` 통과
- [ ] `npm run preview` 확인, 360px·데스크톱 레이아웃, 브라우저 콘솔에 에러·경고 없음
- [ ] README 화면 표, `console/CLAUDE.md`, `docs/design-notes.md`, `docs/roadmap.md` 갱신
- [ ] task.md 체크리스트 모두 완료

## 메모
