import {
  useCallback,
  useEffect,
  useReducer,
  useRef,
  type RefObject,
} from 'react';
import { isAbortError } from '../data/apiClient';
import { ErrorCode, toErrorDetail, type ErrorDetail } from '../errors/AppError';
import {
  authFormReducer,
  createAuthFormState,
  type AuthFormState,
  type AuthFormVia,
} from '../lib/authFormReducer';
import type {
  AuthField,
  AuthFormValues,
  FieldError,
} from '../lib/authValidation';

/** 입력란마다 초점을 옮길 ref. */
export type AuthFieldRefs = Record<
  AuthField,
  RefObject<HTMLInputElement | null>
>;

/** 로그인·가입 폼 hook이 화면에 넘기는 값. */
export type AuthFormHandle = {
  state: AuthFormState;
  refs: AuthFieldRefs;
  /** 유저가 입력란을 고쳤다. */
  edit: (field: AuthField, value: string) => void;
  /** 제출한다. 처리 중이면 무시한다. */
  submit: () => void;
  /**
   * 폼의 두 번째 동작(로그인 화면의 체험하기)을 시작한다. 입력을 쓰지 않아 검증하지 않는다.
   * 처리 중이면 무시하고, 설정에 `alternate`가 없으면 아무 일도 하지 않는다(가입 폼).
   */
  submitAlternate: () => void;
};

/** 폼마다 다른 부분. */
export type AuthFormConfig = {
  initial: { email?: string; notice?: ErrorDetail | null };
  /** 콘솔 검증. 첫 번째로 틀린 필드를 돌려준다. */
  findError: (values: AuthFormValues) => FieldError | null;
  /**
   * 요청과 성공 처리(저장, 이동). 던진 에러는 폼 에러가 된다.
   * `signal`이 취소되면 결과를 버린다.
   */
  run: (values: AuthFormValues, signal: AbortSignal) => Promise<void>;
  /** 두 번째 동작의 요청과 성공 처리. 제출과 같은 잠금·취소·실패 처리를 쓴다. */
  alternate?: (signal: AbortSignal) => Promise<void>;
};

/**
 * 로그인·가입 폼의 공통 흐름(spec "폼 공통 동작", plan "두 폼 hook의 공통 방식").
 * - 연타: `submittingRef`로 요청 시작 자체를 막는다(reducer의 무시는 화면 상태용).
 * - 취소: 제출마다 `AbortController`를 새로 만들고 언마운트하면 abort한다. 취소된 결과는 버린다.
 * - 초점: reducer의 초점 요청이 바뀌면 그 필드로 옮긴다.
 * - 로그인 실패(`USER_INVALID_CREDENTIALS`)면 비밀번호를 비우고 그리로 초점을 옮긴다.
 * - 두 번째 동작(`alternate`, 046)도 같은 `submittingRef`로 막아, 제출과 같은 틱에 겹쳐도 요청은 하나다.
 */
export function useAuthForm(config: AuthFormConfig): AuthFormHandle {
  const { initial, findError, run, alternate } = config;
  const [state, dispatch] = useReducer(
    authFormReducer,
    initial,
    createAuthFormState,
  );
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const passwordConfirmRef = useRef<HTMLInputElement>(null);
  const submittingRef = useRef(false);
  // 제출할 때 읽을 최신 입력값. 렌더의 closure만 쓰면 입력과 제출이 한 작업 안에서 일어날 때
  // (자동완성 확장 등) 바뀌기 전 값으로 검증한다. reducer의 values와 같은 규칙으로 맞춘다.
  const valuesRef = useRef(state.values);
  const controllerRef = useRef<AbortController | null>(null);

  const { focus } = state;
  useEffect(() => {
    if (focus === null) return;
    const refs: AuthFieldRefs = {
      email: emailRef,
      password: passwordRef,
      passwordConfirm: passwordConfirmRef,
    };
    refs[focus.field].current?.focus();
  }, [focus]);

  useEffect(() => {
    return () => controllerRef.current?.abort();
  }, []);

  const edit = useCallback((field: AuthField, value: string) => {
    if (submittingRef.current) return; // reducer도 처리 중 고치기를 무시한다
    valuesRef.current = { ...valuesRef.current, [field]: value };
    dispatch({ type: 'edit', field, value });
  }, []);

  /** 요청을 시작한다. 호출 전에 `submittingRef`가 비어 있음을 확인해야 한다. */
  const start = useCallback(
    (via: AuthFormVia, request: (signal: AbortSignal) => Promise<void>) => {
      submittingRef.current = true;
      dispatch({ type: 'submit', via });
      const controller = new AbortController();
      controllerRef.current = controller;
      request(controller.signal).catch((error: unknown) => {
        if (controller.signal.aborted || isAbortError(error)) return;
        submittingRef.current = false;
        const detail = toErrorDetail(error);
        const clearPassword =
          detail.code === ErrorCode.USER_INVALID_CREDENTIALS.code;
        if (clearPassword) {
          valuesRef.current = { ...valuesRef.current, password: '' };
        }
        dispatch({ type: 'failed', error: detail, clearPassword });
      });
    },
    [],
  );

  const submit = useCallback(() => {
    if (submittingRef.current) return;
    const values = valuesRef.current;
    const fieldError = findError(values);
    if (fieldError !== null) {
      dispatch({ type: 'fieldInvalid', fieldError });
      return;
    }
    start('form', (signal) => run(values, signal));
  }, [findError, run, start]);

  const submitAlternate = useCallback(() => {
    if (submittingRef.current || alternate === undefined) return;
    start('alternate', alternate);
  }, [alternate, start]);

  return {
    state,
    refs: {
      email: emailRef,
      password: passwordRef,
      passwordConfirm: passwordConfirmRef,
    },
    edit,
    submit,
    submitAlternate,
  };
}
