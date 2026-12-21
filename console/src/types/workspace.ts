/**
 * 목록·상세 응답의 관찰 상태(`status`). 콘솔이 모르는 값은 repository가 `'unknown'`으로 바꾼다
 * (그 항목만 "알 수 없음"으로 보이고 목록 전체는 그린다).
 */
export type WorkspaceStatus =
  'pending' | 'running' | 'stopped' | 'failed' | 'deleting' | 'unknown';

/** 유저가 바꾸는 원하는 상태(`desired_state`). 모르는 값은 `'unknown'`. */
export type DesiredState = 'running' | 'stopped' | 'unknown';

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
  /** 접속 URL(`{scheme}://{host}[:{port}]/`). operator가 아직 쓰지 않았으면 null. */
  url: string | null;
  createdAt: Date;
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
