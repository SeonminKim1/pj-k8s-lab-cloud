/** 에러 항목 하나: 식별자와 사용자에게 보여 줄 문구. */
export type ErrorDetail = {
  code: string;
  message: string;
};

/**
 * 예상한 에러 목록. 기능 spec의 에러 케이스마다 항목을 추가한다.
 * 서버 에러와 같은 항목은 서버 code를 그대로 쓰고, 문구는 콘솔 것을 쓴다.
 * (`erasableSyntaxOnly` 설정 때문에 enum 대신 `as const` 객체를 쓴다)
 */
export const ErrorCode = {
  UNKNOWN_ERROR: {
    code: 'unknown_error',
    message: '알 수 없는 오류가 발생했어요. 잠시 후 다시 시도해 주세요.',
  },
  NETWORK_ERROR: {
    code: 'network_error',
    message:
      '서버에 연결하지 못했어요. 네트워크를 확인하고 다시 시도해 주세요.',
  },

  // 서버 code: 요청 검증 실패 중 필드 전용 code가 없는 것(type·size 등). 콘솔은 서버가 준 값만
  // 보내므로, 열어 둔 화면의 선택지가 그사이 서버에서 바뀐 경우다.
  INVALID_PARAMETER: {
    code: 'invalid_parameter',
    message: '요청 값이 올바르지 않아요. 새로고침한 뒤 다시 시도해 주세요.',
  },

  // 서버 code (docs/003-api-auth/spec.md)
  AUTH_INVALID_TOKEN: {
    code: 'auth_invalid_token',
    message: '로그인이 만료됐어요. 다시 로그인해 주세요.',
  },
  USER_INVALID_CREDENTIALS: {
    code: 'user_invalid_credentials',
    message: '이메일 또는 비밀번호가 올바르지 않아요.',
  },
  USER_INVALID_EMAIL: {
    code: 'user_invalid_email',
    message: '이메일 형식이 올바르지 않아요.',
  },
  USER_INVALID_PASSWORD: {
    code: 'user_invalid_password',
    message: '비밀번호 형식이 올바르지 않아요.',
  },
  USER_EMAIL_DUPLICATED: {
    code: 'user_email_duplicated',
    message: '이미 가입된 이메일이에요. 방금 가입했다면 로그인해 주세요.',
  },
  // 가입·로그인·체험하기의 시도 제한(429). 남은 초(`Retry-After`)는 보이지 않는다(046 SPEC).
  AUTH_RATE_LIMITED: {
    code: 'auth_rate_limited',
    message: '시도가 너무 많아요. 잠시 후 다시 시도해 주세요.',
  },

  // 서버 code (docs/010-api-workspace/spec.md)
  WORKSPACE_NOT_FOUND: {
    code: 'workspace_not_found',
    message: '이미 삭제됐거나 찾을 수 없는 workspace예요.',
  },
  WORKSPACE_INVALID_NAME: {
    code: 'workspace_invalid_name',
    message: '이름 형식이 올바르지 않아요. 이름 규칙을 확인해 주세요.',
  },
  WORKSPACE_NAME_DUPLICATED: {
    code: 'workspace_name_duplicated',
    message: '같은 이름의 workspace가 이미 있어요.',
  },
  WORKSPACE_NAME_DELETING: {
    code: 'workspace_name_deleting',
    message:
      '같은 이름의 workspace를 지우고 있어요. 잠시 후 다시 시도하거나 다른 이름을 써 주세요.',
  },
  // 한도 값(10개)은 서버 설정이라 문구에 적지 않는다.
  WORKSPACE_LIMIT_EXCEEDED: {
    code: 'workspace_limit_exceeded',
    message:
      '만들 수 있는 workspace 개수를 넘었어요. 쓰지 않는 workspace를 지워 주세요. 방금 지웠다면 잠시 후 다시 시도해 주세요.',
  },
  TENANT_NOT_READY: {
    code: 'tenant_not_ready',
    message: '계정을 준비하고 있어요. 잠시 후 다시 시도해 주세요.',
  },

  // 콘솔에서만 생기는 code
  EMAIL_REQUIRED: {
    code: 'email_required',
    message: '이메일을 입력해 주세요.',
  },
  PASSWORD_REQUIRED: {
    code: 'password_required',
    message: '비밀번호를 입력해 주세요.',
  },
  PASSWORD_LENGTH: {
    code: 'password_length',
    message: '비밀번호는 8~128자로 입력해 주세요.',
  },
  PASSWORD_MISMATCH: {
    code: 'password_mismatch',
    message: '비밀번호가 서로 달라요.',
  },
  SIGNUP_LOGIN_FAILED: {
    code: 'signup_login_failed',
    message: '가입되었어요. 로그인해 주세요.',
  },
  WORKSPACE_REFRESH_FAILED: {
    code: 'workspace_refresh_failed',
    message: '최신 상태를 불러오지 못했어요. 자동으로 다시 시도해요.',
  },
  POPUP_BLOCKED: {
    code: 'popup_blocked',
    message: '새 탭을 열지 못했어요. 팝업 차단을 해제해 주세요.',
  },
  WORKSPACE_ACCESS_NOT_READY: {
    code: 'workspace_access_not_ready',
    message: '접속 준비 중이에요. 잠시 후 다시 열어 주세요.',
  },
  WORKSPACE_TOKEN_NOT_READY: {
    code: 'workspace_token_not_ready',
    message: '토큰이 아직 준비되지 않았어요. 잠시 후 다시 복사해 주세요.',
  },
  CLIPBOARD_WRITE_FAILED: {
    code: 'clipboard_write_failed',
    message: '브라우저가 클립보드 쓰기를 막았어요.',
  },
  WORKSPACE_NAME_REQUIRED: {
    code: 'workspace_name_required',
    message: '이름을 입력해 주세요.',
  },
} as const satisfies Record<string, ErrorDetail>;

/**
 * 서버 응답으로 올 수 있는 code. 콘솔 전용 code는 서버 응답으로 매핑하지 않는다.
 * 서버 code 항목을 `ErrorCode`에 더하면 여기에도 더한다(빠뜨리면 `UNKNOWN_ERROR`가 된다).
 */
const SERVER_ERRORS: readonly ErrorDetail[] = [
  ErrorCode.UNKNOWN_ERROR,
  ErrorCode.INVALID_PARAMETER,
  ErrorCode.AUTH_INVALID_TOKEN,
  ErrorCode.USER_INVALID_CREDENTIALS,
  ErrorCode.USER_INVALID_EMAIL,
  ErrorCode.USER_INVALID_PASSWORD,
  ErrorCode.USER_EMAIL_DUPLICATED,
  ErrorCode.AUTH_RATE_LIMITED,
  ErrorCode.WORKSPACE_NOT_FOUND,
  ErrorCode.WORKSPACE_INVALID_NAME,
  ErrorCode.WORKSPACE_NAME_DUPLICATED,
  ErrorCode.WORKSPACE_NAME_DELETING,
  ErrorCode.WORKSPACE_LIMIT_EXCEEDED,
  ErrorCode.TENANT_NOT_READY,
];

/** 서버 에러 응답의 code를 콘솔 에러 항목으로 바꾼다. 모르는 code는 `UNKNOWN_ERROR`. */
export function errorDetailFromCode(code: string): ErrorDetail {
  return (
    SERVER_ERRORS.find((detail) => detail.code === code) ??
    ErrorCode.UNKNOWN_ERROR
  );
}

/** 예상한 에러. `throw new AppError(ErrorCode.XXX)`로 던진다. */
export class AppError extends Error {
  readonly code: string;

  constructor(detail: ErrorDetail, options?: { cause?: unknown }) {
    super(detail.message, options);
    this.name = 'AppError';
    this.code = detail.code;
  }
}

/** 값이 AppError인지 확인한다(hook에서 catch한 값을 좁힐 때 쓴다). */
export function isAppError(value: unknown): value is AppError {
  return value instanceof AppError;
}

/** catch한 값을 화면에 보일 에러 항목으로 바꾼다. AppError가 아니면 `UNKNOWN_ERROR`. */
export function toErrorDetail(error: unknown): ErrorDetail {
  return isAppError(error)
    ? { code: error.code, message: error.message }
    : ErrorCode.UNKNOWN_ERROR;
}
