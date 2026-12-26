import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorCode } from '../errors/AppError';
import { useSignupForm, type SignupFormHandle } from '../hooks/useSignupForm';
import {
  createAuthFormState,
  type AuthFormState,
} from '../lib/authFormReducer';
import { SignupPage } from './SignupPage';

vi.mock('../hooks/useSignupForm', () => ({ useSignupForm: vi.fn() }));
const useSignupFormMock = vi.mocked(useSignupForm);

function handle(
  state: Partial<AuthFormState> = {},
  showLoginLink = false,
): SignupFormHandle {
  return {
    state: { ...createAuthFormState(), ...state },
    refs: {
      email: createRef<HTMLInputElement>(),
      password: createRef<HTMLInputElement>(),
      passwordConfirm: createRef<HTMLInputElement>(),
    },
    edit: vi.fn(),
    submit: vi.fn(),
    submitAlternate: vi.fn(),
    showLoginLink,
  };
}

function renderPage(form: SignupFormHandle): void {
  useSignupFormMock.mockReturnValue(form);
  render(
    <MemoryRouter initialEntries={['/signup']}>
      <Routes>
        <Route path="/signup" element={<SignupPage />} />
        <Route path="/login" element={<p>로그인 화면</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('SignupPage', () => {
  it('세 입력란을 라벨로 입력하고 제출한다', async () => {
    const form = handle();
    renderPage(form);
    await userEvent.type(screen.getByLabelText('이메일'), 'a');
    await userEvent.type(screen.getByLabelText('비밀번호'), 'p');
    await userEvent.type(screen.getByLabelText('비밀번호 확인'), 'q');
    await userEvent.click(screen.getByRole('button', { name: '가입하기' }));
    expect(form.edit).toHaveBeenCalledWith('email', 'a');
    expect(form.edit).toHaveBeenCalledWith('password', 'p');
    expect(form.edit).toHaveBeenCalledWith('passwordConfirm', 'q');
    expect(form.submit).toHaveBeenCalledTimes(1);
    expect(form.refs.passwordConfirm.current).toBe(
      screen.getByLabelText('비밀번호 확인'),
    );
  });

  it('비밀번호 안내 8~128자를 입력란에 잇는다', () => {
    renderPage(handle());
    expect(screen.getByLabelText('비밀번호')).toHaveAccessibleDescription(
      '8~128자',
    );
  });

  it('비밀번호 확인 에러를 그 입력란에 보인다', () => {
    renderPage(
      handle({
        fieldError: {
          field: 'passwordConfirm',
          error: ErrorCode.PASSWORD_MISMATCH,
        },
      }),
    );
    expect(screen.getByLabelText('비밀번호 확인')).toHaveAccessibleDescription(
      ErrorCode.PASSWORD_MISMATCH.message,
    );
  });

  it('중복 이메일이면 폼 에러 안의 로그인 링크로 로그인 화면에 간다', async () => {
    renderPage(handle({ formError: ErrorCode.USER_EMAIL_DUPLICATED }, true));
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(ErrorCode.USER_EMAIL_DUPLICATED.message);
    const links = screen.getAllByRole('link', { name: '로그인' });
    expect(links).toHaveLength(2);
    await userEvent.click(links[0]);
    expect(screen.getByText('로그인 화면')).toBeInTheDocument();
  });

  it('다른 폼 에러에는 로그인 링크를 붙이지 않는다', () => {
    renderPage(handle({ formError: ErrorCode.NETWORK_ERROR }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      ErrorCode.NETWORK_ERROR.message,
    );
    expect(screen.getAllByRole('link', { name: '로그인' })).toHaveLength(1);
  });

  it('처리 중에는 버튼 문구가 바뀌고 잠긴다', () => {
    renderPage(handle({ submitting: true }));
    expect(screen.getByRole('button', { name: '가입 중…' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });
});
