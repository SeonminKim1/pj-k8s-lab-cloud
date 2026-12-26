import type { ErrorDetail } from '../errors/AppError';
import type { AuthField, AuthFormValues, FieldError } from './authValidation';

/** 초점을 옮길 요청. 같은 필드를 다시 요청해도 effect가 돌도록 `seq`를 올린다. */
export type FocusRequest = {
  field: AuthField;
  seq: number;
};

/** 요청을 시작한 쪽. `form`은 폼 제출, `alternate`는 폼의 두 번째 동작(로그인 화면의 체험하기, 046). */
export type AuthFormVia = 'form' | 'alternate';

/** 가입·로그인 폼 상태. */
export type AuthFormState = {
  values: AuthFormValues;
  fieldError: FieldError | null;
  /** 서버·네트워크 에러. 폼 위에 `role="alert"`로 보인다. */
  formError: ErrorDetail | null;
  /** 들어올 때 받은 안내(세션 만료, 가입 완료). 제출하면 사라진다. */
  notice: ErrorDetail | null;
  /** 어느 쪽이든 처리 중. `pendingVia`와 `submit`·`failed`에서만 함께 바뀐다. */
  submitting: boolean;
  /** 처리 중인 쪽. 처리 중이 아니면 null. 버튼 문구를 고르는 데 쓴다. */
  pendingVia: AuthFormVia | null;
  focus: FocusRequest | null;
};

/** 폼 상태를 바꾸는 동작. */
export type AuthFormAction =
  /** 유저가 입력란을 고쳤다. */
  | { type: 'edit'; field: AuthField; value: string }
  /** 콘솔 검증에 걸렸다(요청을 보내지 않는다). */
  | { type: 'fieldInvalid'; fieldError: FieldError }
  /** 요청을 시작한다(폼 제출은 검증 통과 뒤). `via`가 없으면 `form`. */
  | { type: 'submit'; via?: AuthFormVia }
  /** 요청이 실패했다. `clearPassword`면 비밀번호를 비우고 초점을 옮긴다. */
  | { type: 'failed'; error: ErrorDetail; clearPassword?: boolean };

/** 처음 폼 상태. 받은 이메일로 입력란을 채우고 받은 안내를 보인다. */
export function createAuthFormState(
  init: { email?: string; notice?: ErrorDetail | null } = {},
): AuthFormState {
  return {
    values: { email: init.email ?? '', password: '', passwordConfirm: '' },
    fieldError: null,
    formError: null,
    notice: init.notice ?? null,
    submitting: false,
    pendingVia: null,
    focus: null,
  };
}

function nextFocus(state: AuthFormState, field: AuthField): FocusRequest {
  return { field, seq: (state.focus?.seq ?? 0) + 1 };
}

/**
 * 폼 상태 전이(spec "폼 공통 동작").
 * - 유저가 고친 필드의 필드 에러와 폼 에러를 지운다. 코드가 비우는 것(`failed`의 비밀번호)은 고친 것이 아니다.
 * - 처리 중에는 고치기·제출·검증 결과를 무시한다.
 * - 제출(검증 실패 포함)하면 모든 에러와 안내를 지우고 새로 판정한다.
 */
export function authFormReducer(
  state: AuthFormState,
  action: AuthFormAction,
): AuthFormState {
  switch (action.type) {
    case 'edit': {
      if (state.submitting) return state;
      return {
        ...state,
        values: { ...state.values, [action.field]: action.value },
        fieldError:
          state.fieldError?.field === action.field ? null : state.fieldError,
        formError: null,
      };
    }
    case 'fieldInvalid': {
      if (state.submitting) return state;
      return {
        ...state,
        fieldError: action.fieldError,
        formError: null,
        notice: null,
        focus: nextFocus(state, action.fieldError.field),
      };
    }
    case 'submit': {
      if (state.submitting) return state;
      return {
        ...state,
        fieldError: null,
        formError: null,
        notice: null,
        submitting: true,
        pendingVia: action.via ?? 'form',
      };
    }
    case 'failed': {
      if (!action.clearPassword) {
        return {
          ...state,
          submitting: false,
          pendingVia: null,
          formError: action.error,
        };
      }
      return {
        ...state,
        submitting: false,
        pendingVia: null,
        formError: action.error,
        values: { ...state.values, password: '' },
        focus: nextFocus(state, 'password'),
      };
    }
  }
}
