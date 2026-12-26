/** 보관한 로그인 상태. `expiresAt`은 로그인 응답을 받은 시각 + `expires_in`(epoch ms). */
export type Session = {
  accessToken: string;
  expiresAt: number;
};

/** 로그인 API 응답에서 콘솔이 쓰는 값. `expiresIn`은 초 단위 양의 정수. */
export type LoginResult = {
  accessToken: string;
  expiresIn: number;
};

/** 공용 체험 계정의 유저 ID(`docs/045-api-auth-trial-and-rate-limit/spec.md`). 콘솔에서 유일한 정의다. */
export const TRIAL_USER_ID = 'trial';

/** 내 정보 조회 API 응답에서 콘솔이 쓰는 값. */
export type CurrentUser = {
  id: string;
  email: string;
};

/** 가입·로그인 요청에 보내는 값. 비밀번호는 요청에만 쓰고 어디에도 보관하지 않는다. */
export type Credentials = {
  email: string;
  password: string;
};

/** 로그인 화면에 들어올 때 받는 안내 종류. */
export type AuthNotice = 'session_expired' | 'signup_login_failed';

/** 로그인 화면으로 보낼 때 라우터 state로 넘기는 값. 비밀번호는 넣지 않는다. */
export type LoginLocationState = {
  /** 로그인 뒤 돌아갈 경로(`pathname + search`). */
  from?: string;
  notice?: AuthNotice;
  /** 입력란을 미리 채울 이메일(가입 후 자동 로그인 실패). */
  email?: string;
};
