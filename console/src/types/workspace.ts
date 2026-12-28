/**
 * 목록·상세 응답의 관찰 상태(`status`). 콘솔이 모르는 값은 repository가 `'unknown'`으로 바꾼다
 * (그 항목만 "알 수 없음"으로 보이고 목록 전체는 그린다).
 */
export type WorkspaceStatus =
  'pending' | 'running' | 'stopped' | 'failed' | 'deleting' | 'unknown';

/** 유저가 바꾸는 원하는 상태(`desired_state`). 모르는 값은 `'unknown'`. */
export type DesiredState = 'running' | 'stopped' | 'unknown';

/** 멈춘 이유(`stop_reason`). 모르는 값은 repository가 null로 바꾼다(안내 없이 그린다). */
export type StopReason = 'idle' | 'user';

/** 목록 항목에서 콘솔이 쓰는 값. 노트북 토큰은 없다(상세에만 있다). */
export type Workspace = {
  name: string;
  /** 서버 값 그대로(지금은 `notebook`). */
  type: string;
  /** 서버 값 그대로(`small`·`medium`·`large`). 화면에 그대로 보인다. */
  size: string;
  desiredState: DesiredState;
  status: WorkspaceStatus;
  /** 실패 사유 코드. `failed`가 아니면 null. */
  reason: string | null;
  /** 멈춘 이유. 원하는 상태가 `running`이거나 정리 중이면 null. */
  stopReason: StopReason | null;
  /** 접속 URL(`{scheme}://{host}[:{port}]/`). operator가 아직 쓰지 않았으면 null. */
  url: string | null;
  createdAt: Date;
};

/** 사이드바 요약 패널의 값(`summarizeWorkspaces`). */
export type WorkspaceSummary = {
  /** 목록의 항목 수(정리 중·알 수 없음 포함). */
  total: number;
  /** 서버 `status`가 `running`인 항목 수(화면의 "중지 중" 포함). */
  running: number;
  /** 실행 중인 항목의 시간당 단가 합(정수 원). 단가를 모르는 것이 하나라도 있으면 null. */
  pricePerHour: number | null;
};

/** 상세 응답. 토큰은 열기 흐름의 지역 변수로만 다루고 상태·저장소에 두지 않는다. */
export type WorkspaceDetail = Workspace & {
  token: string | null;
};

/** 화면에 보이는 상태(SPEC "표시 상태"). `unknown`은 모르는 값이 온 항목. */
export type DisplayStatus =
  | 'deleting'
  | 'failed'
  | 'stopping'
  | 'starting'
  | 'pending'
  | 'running'
  | 'stopped'
  | 'unknown';

/** 항목의 버튼 하나. */
export type WorkspaceAction = 'open' | 'stop' | 'start' | 'delete';

/** 버튼 하나의 상태. */
export type ActionAvailability = 'hidden' | 'disabled' | 'enabled';

/** 크기 프리셋 하나(`GET /workspace-sizes`의 항목). 값은 서버가 준 정수 기본 단위 그대로다. */
export type WorkspaceSizeOption = {
  /** 생성 요청의 `size`에 넣는 값. 서버 값 그대로(모르는 이름도 그린다). */
  size: string;
  cpuMillicores: number;
  memoryBytes: number;
  /** 디스크(PVC) 용량. 과금하지 않는다. */
  storageBytes: number;
  /** 지금 적용되는 단가(정수 원/시간). */
  pricePerHour: number;
};

/** 크기 목록 응답. `defaultSize`는 `items`의 `size` 중 하나다(repository가 확인한다). */
export type WorkspaceSizeList = {
  items: readonly WorkspaceSizeOption[];
  defaultSize: string;
};

/** 목록 상태 필터(SPEC "검색·필터"). `all` 말고는 URL `status` 값과 같다. */
export type WorkspaceStatusFilter =
  'all' | 'running' | 'pending' | 'stopped' | 'failed' | 'deleting';

/** 목록 표에서 정렬할 수 있는 열(040 SPEC "열과 방향"). */
export type WorkspaceSortColumn = 'name' | 'status' | 'created';

/** 목록 표의 정렬. 기본은 만든 시각 내림(최신순). */
export type WorkspaceSort = {
  column: WorkspaceSortColumn;
  direction: 'asc' | 'desc';
};

/**
 * 요금 칸 하나(SPEC "요금 칸"). 단가는 정수 원/시간.
 * - `none`: 비움("—") / `free`: "과금 없음" / `freeKeepFiles`: "과금 없음 · 파일 보존"
 * - `perHour`: 과금 중 / `perHourPending`: 단가와 "준비되면 과금"
 */
export type PriceCell =
  | { kind: 'none' }
  | { kind: 'free' }
  | { kind: 'freeKeepFiles' }
  | { kind: 'perHour'; price: number }
  | { kind: 'perHourPending'; price: number };

/** 행의 동작 배치(SPEC "동작 배치"): 주 버튼 하나와 `⋯` 메뉴 항목. */
export type RowActions = {
  primary: { action: 'open' | 'start'; availability: ActionAvailability };
  menu: readonly {
    action: 'stop' | 'delete';
    availability: ActionAvailability;
  }[];
};

/** 상세 화면 개요의 사양 문구(크기 목록에서 찾은 값). */
/** 상세 개요의 사양(053): 숫자와 단위를 나눠 화면이 단위를 흐리게 그린다. */
export type WorkspaceSpecValues = {
  cpu: SpecValue;
  memory: SpecValue;
  storage: SpecValue;
};

/** 상세 화면에 그릴 값(027 SPEC "표시 데이터"). 화면이 lib로 정해 넘긴다(표시 전용). */
export type WorkspaceDetailView = {
  name: string;
  type: string;
  /** 타입 앞 로고(목록 이름 칸과 같은 값, 053). */
  logo: WorkspaceLogo | null;
  size: string;
  /** 유형 태그의 단계(052). 크기 목록을 모르거나 목록에 없으면 null. */
  sizeLevel: SizeLevelView | null;
  status: DisplayStatus;
  /** 실패 사유 문구. 실패가 아니면 null. */
  failureText: string | null;
  /** 실패 띠 앞의 짧은 사유(목록 ⓘ 이름과 같은 말, 053). 실패가 아니면 null. */
  failureShort: string | null;
  /** 유휴 자동 중지 안내를 보일지(036 SPEC "표시 조건"). */
  idleStopped: boolean;
  price: PriceCell;
  /** 크기 목록을 모르거나 `size`가 없으면 null(세 칸 모두 "—"). */
  spec: WorkspaceSpecValues | null;
  createdAtText: string;
  url: string | null;
  actions: RowActions;
  canCopyUrl: boolean;
  canCopyToken: boolean;
};

/**
 * 목록 표 상태 칸의 안내(038 SPEC "상태 칸"). 실패는 짧은 사유와 풍선 문장을 lib가 정하고,
 * 자동 중지는 문구가 화면 쪽 상수라(036) 종류만 넘긴다.
 */
export type TableStatusHint =
  { kind: 'failure'; short: string; text: string } | { kind: 'idle' };

/** 목록 표 만든 시각 칸의 글자(052 SPEC "목록 표"). */
export type CreatedAtView = {
  /** 보이는 한국 시각 `YYYY-MM-DD HH:mm`. */
  text: string;
  /** `<time dateTime>`에 둘 ISO 문자열. */
  iso: string;
};

/** 크기 단계 막대: 목록 순서의 몇 번째까지 채울지(`filled`, 1부터)와 막대 수(`total`). 목록 표·요금 표가 쓴다(049). */
export type SizeLevelView = { filled: number; total: number };

/** 숫자와 단위를 나눈 사양 값("0.5" + "vCPU"). 화면은 단위를 흐리게 그린다(052). */
export type SpecValue = { value: string; unit: string };

/**
 * 목록 표의 인스턴스 유형·CPU·메모리 칸(052 SPEC "목록 표"). 크기 목록을 모르거나 `size`가 목록에 없으면
 * `level`·`cpu`·`memory`가 null(유형은 이름만, CPU·메모리는 "—").
 */
export type SizeCellView = {
  /** 유형 이름(`size` 값 그대로). */
  name: string;
  /** 단계 막대. */
  level: SizeLevelView | null;
  cpu: SpecValue | null;
  memory: SpecValue | null;
};

/** 이름 앞 종류 표시(041 SPEC "이름 칸"). 표시가 없는 종류는 null. */
export type WorkspaceLogo = 'jupyter';

/** 표의 행 하나. 값은 화면이 lib로 정해 넘긴다(표시 전용). */
export type WorkspaceTableRow = {
  name: string;
  /** 인스턴스 유형·CPU·메모리 칸(052). */
  size: SizeCellView;
  status: DisplayStatus;
  /** 상태 칸의 안내(짧은 사유 + ⓘ). 없으면 null. */
  hint: TableStatusHint | null;
  /** 이름 앞 종류 표시. 없으면 null. */
  logo: WorkspaceLogo | null;
  /** 만든 시각 칸의 글자(한국 시각). */
  createdAt: CreatedAtView;
  actions: RowActions;
};

/** 예약된 다음 목록 요청(049 SPEC "다음 새로 고침 막대"). `at`은 예약한 시각(ms), `delayMs`는 간격. */
export type NextRefresh = {
  at: number;
  delayMs: number;
};
