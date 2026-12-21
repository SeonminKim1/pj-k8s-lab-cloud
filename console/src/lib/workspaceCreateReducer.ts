import { ErrorCode, type ErrorDetail } from '../errors/AppError';
import type { WorkspaceSizeOption } from '../types/workspace';

/**
 * 크기 선택지 상태. 선택지와 선택한 크기는 `ready`에만 있어, 크기가 준비되지 않았을 때의 제출이
 * 타입으로 막힌다.
 */
export type SizeChoiceState =
  | { status: 'loading' }
  | { status: 'failed'; error: ErrorDetail }
  | {
      status: 'ready';
      options: readonly WorkspaceSizeOption[];
      selected: string;
    };

/** 만들기 대화상자 상태(SPEC "화면 상태"). */
export type WorkspaceCreateState = {
  name: string;
  sizes: SizeChoiceState;
  /** 이름 칸 에러(빈 값, 이름에 관한 서버 에러). */
  nameError: ErrorDetail | null;
  /** 대화상자 알림 영역의 만들기 에러. 크기 불러오기 실패 문구는 `sizes`에 있다. */
  formError: ErrorDetail | null;
  submitting: boolean;
  /**
   * 이름 칸에 초점을 줄 요청 번호. 값이 바뀔 때마다 초점을 준다(같은 칸을 다시 요청해도 effect가
   * 돌도록 올린다). 처음 값 1은 "열면 이름 칸에 초점"(SPEC 접근성)이다.
   */
  focusNameSeq: number;
};

/** 대화상자 상태를 바꾸는 동작. */
export type WorkspaceCreateAction =
  /** 크기 목록을 (다시) 부른다. */
  | { type: 'sizesLoading' }
  | {
      type: 'sizesLoaded';
      options: readonly WorkspaceSizeOption[];
      defaultSize: string;
    }
  | { type: 'sizesFailed'; error: ErrorDetail }
  | { type: 'editName'; name: string }
  | { type: 'selectSize'; size: string }
  /** 콘솔 검증에 걸렸다(요청을 보내지 않는다). */
  | { type: 'nameInvalid'; error: ErrorDetail }
  /** 검증을 통과해 요청을 시작한다. */
  | { type: 'submit' }
  | { type: 'failed'; error: ErrorDetail }
  | { type: 'succeeded' };

/** 이름 칸에 보일 서버 에러(유저가 고칠 곳이 이름이다). 나머지는 대화상자 알림 영역. */
const NAME_ERROR_CODES: ReadonlySet<string> = new Set([
  ErrorCode.WORKSPACE_NAME_REQUIRED.code,
  ErrorCode.WORKSPACE_INVALID_NAME.code,
  ErrorCode.WORKSPACE_NAME_DUPLICATED.code,
  ErrorCode.WORKSPACE_NAME_DELETING.code,
]);

/** 에러를 이름 칸에 보일지 본다. */
export function isNameError(code: string): boolean {
  return NAME_ERROR_CODES.has(code);
}

/**
 * 만들기 실패 뒤 서버에서 만들어졌는지 알 수 없는지 본다(네트워크 오류, 500·모르는 응답). 그때는
 * 목록을 다시 읽어 결과를 보인다(SPEC "결과를 모르면 목록을 다시 읽는다"). 400 code는 서버가
 * 거절했다는 뜻이라 해당하지 않는다.
 */
export function isResultUnknown(code: string): boolean {
  return (
    code === ErrorCode.NETWORK_ERROR.code ||
    code === ErrorCode.UNKNOWN_ERROR.code
  );
}

/**
 * 이름의 콘솔 검증. 빈 값·공백뿐만 막는다(형식은 서버가 판정한다). 통과하면 null.
 * 보낼 때는 앞뒤 공백을 지운다(`useWorkspaceCreate`). 공백은 이름 규칙에 없어 다른 이름이 되지 않는다.
 */
export function findNameError(name: string): ErrorDetail | null {
  return name.trim() === '' ? ErrorCode.WORKSPACE_NAME_REQUIRED : null;
}

/** 대화상자를 열 때의 상태: 빈 이름, 크기 불러오는 중, 이름 칸 초점 요청. */
export const initialWorkspaceCreateState: WorkspaceCreateState = {
  name: '',
  sizes: { status: 'loading' },
  nameError: null,
  formError: null,
  submitting: false,
  focusNameSeq: 1,
};

/** 알림 영역에 보일 문구. 만들기 에러가 있으면 그것, 없으면 크기 불러오기 실패. */
export function alertOf(state: WorkspaceCreateState): ErrorDetail | null {
  if (state.formError !== null) return state.formError;
  return state.sizes.status === 'failed' ? state.sizes.error : null;
}

/** 만들기를 보낼 수 있는지 본다(크기 준비됨, 처리 중 아님). */
export function canSubmit(state: WorkspaceCreateState): boolean {
  return state.sizes.status === 'ready' && !state.submitting;
}

function withNameError(
  state: WorkspaceCreateState,
  error: ErrorDetail,
): WorkspaceCreateState {
  return {
    ...state,
    nameError: error,
    formError: null,
    focusNameSeq: state.focusNameSeq + 1,
  };
}

/**
 * 대화상자 상태 전이(SPEC "화면 상태").
 * - 이름을 고치면 이름 칸 에러만 지운다. 대화상자 에러는 다음 만들기에서 지운다.
 * - 처리 중에는 이름·크기 고치기와 제출을 무시한다.
 * - 크기 불러오기 실패·다시 시도 사이에도 이름은 남는다.
 */
export function workspaceCreateReducer(
  state: WorkspaceCreateState,
  action: WorkspaceCreateAction,
): WorkspaceCreateState {
  switch (action.type) {
    case 'sizesLoading':
      return { ...state, sizes: { status: 'loading' } };
    case 'sizesLoaded':
      return {
        ...state,
        sizes: {
          status: 'ready',
          options: action.options,
          selected: action.defaultSize,
        },
      };
    case 'sizesFailed':
      return { ...state, sizes: { status: 'failed', error: action.error } };
    case 'editName':
      if (state.submitting) return state;
      return { ...state, name: action.name, nameError: null };
    case 'selectSize': {
      const { sizes } = state;
      if (state.submitting || sizes.status !== 'ready') return state;
      if (!sizes.options.some((option) => option.size === action.size)) {
        return state;
      }
      return { ...state, sizes: { ...sizes, selected: action.size } };
    }
    case 'nameInvalid':
      if (!canSubmit(state)) return state;
      return withNameError(state, action.error);
    case 'submit':
      if (!canSubmit(state)) return state;
      return { ...state, nameError: null, formError: null, submitting: true };
    case 'failed': {
      const next = { ...state, submitting: false };
      return isNameError(action.error.code)
        ? withNameError(next, action.error)
        : { ...next, formError: action.error };
    }
    case 'succeeded':
      return { ...state, submitting: false };
  }
}
