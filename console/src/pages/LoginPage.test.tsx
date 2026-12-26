import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ErrorCode } from '../errors/AppError';
import type { AuthFormHandle } from '../hooks/useAuthForm';
import { useLoginForm } from '../hooks/useLoginForm';
import {
  createAuthFormState,
  type AuthFormState,
} from '../lib/authFormReducer';
import { LoginPage } from './LoginPage';

vi.mock('../hooks/useLoginForm', () => ({ useLoginForm: vi.fn() }));
const useLoginFormMock = vi.mocked(useLoginForm);

function handle(state: Partial<AuthFormState> = {}): AuthFormHandle {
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
  };
}

function renderPage(form: AuthFormHandle): void {
  useLoginFormMock.mockReturnValue(form);
  render(
    <MemoryRouter initialEntries={['/login']}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<p>가입 화면</p>} />
      </Routes>
    </MemoryRouter>,
  );
}

afterEach(() => {
  vi.clearAllMocks();
});

describe('LoginPage', () => {
  it('라벨로 입력하면 hook에 고친 값을 올리고, 입력란은 ref에 연결된다', async () => {
    const form = handle();
    renderPage(form);
    await userEvent.type(screen.getByLabelText('이메일'), 'a');
    await userEvent.type(screen.getByLabelText('비밀번호'), 'p');
    expect(form.edit).toHaveBeenCalledWith('email', 'a');
    expect(form.edit).toHaveBeenCalledWith('password', 'p');
    expect(form.refs.email.current).toBe(screen.getByLabelText('이메일'));
    expect(form.refs.password.current).toBe(screen.getByLabelText('비밀번호'));
  });

  it('버튼 클릭과 Enter로 제출한다', async () => {
    const form = handle();
    renderPage(form);
    await userEvent.click(screen.getByRole('button', { name: '로그인' }));
    await userEvent.type(screen.getByLabelText('이메일'), '{Enter}');
    expect(form.submit).toHaveBeenCalledTimes(2);
  });

  it('필드 에러를 입력란 아래에 보이고 입력란에 잇는다', () => {
    renderPage(
      handle({
        fieldError: { field: 'email', error: ErrorCode.EMAIL_REQUIRED },
      }),
    );
    const email = screen.getByLabelText('이메일');
    expect(email).toHaveAttribute('aria-invalid', 'true');
    expect(email).toHaveAccessibleDescription(ErrorCode.EMAIL_REQUIRED.message);
    expect(screen.getByLabelText('비밀번호')).toHaveAttribute(
      'aria-invalid',
      'false',
    );
  });

  it('폼 에러와 안내를 alert로 보인다', () => {
    renderPage(
      handle({
        formError: ErrorCode.USER_INVALID_CREDENTIALS,
        notice: ErrorCode.AUTH_INVALID_TOKEN,
      }),
    );
    const alerts = screen.getAllByRole('alert');
    expect(alerts.map((alert) => alert.textContent)).toEqual([
      ErrorCode.AUTH_INVALID_TOKEN.message,
      ErrorCode.USER_INVALID_CREDENTIALS.message,
    ]);
  });

  it('처리 중에는 버튼이 잠기고 입력란이 읽기 전용이며 클릭해도 제출하지 않는다', async () => {
    const form = handle({ submitting: true, pendingVia: 'form' });
    renderPage(form);
    const button = screen.getByRole('button', { name: '로그인 중…' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).not.toBeDisabled();
    expect(screen.getByLabelText('이메일')).toHaveAttribute('readonly');
    await userEvent.click(button);
    await userEvent.type(screen.getByLabelText('이메일'), '{Enter}');
    expect(form.submit).not.toHaveBeenCalled();
  });

  it('가입하기 링크로 가입 화면에 간다', async () => {
    renderPage(handle());
    await userEvent.click(screen.getByRole('link', { name: '가입하기' }));
    expect(screen.getByText('가입 화면')).toBeInTheDocument();
  });
});

describe('LoginPage 체험하기(046)', () => {
  it('폼 밖의 보조 버튼이고 안내 한 줄을 설명으로 가진다. 누르면 체험하기를 시작한다', async () => {
    const form = handle();
    renderPage(form);
    const trial = screen.getByRole('button', { name: '체험하기' });
    expect(trial).toHaveAttribute('type', 'button');
    expect(trial.closest('form')).toBeNull();
    expect(trial).toHaveAccessibleDescription(
      '가입 없이 공용 체험 계정으로 들어가요. 방문자 모두가 workspace 1개를 함께 써요.',
    );
    await userEvent.click(trial);
    expect(form.submitAlternate).toHaveBeenCalledTimes(1);
    expect(form.submit).not.toHaveBeenCalled();
  });

  it('로그인 입력란에서 Enter를 누르면 로그인만 제출한다', async () => {
    const form = handle();
    renderPage(form);
    await userEvent.type(screen.getByLabelText('이메일'), 'a{Enter}');
    expect(form.submit).toHaveBeenCalledTimes(1);
    expect(form.submitAlternate).not.toHaveBeenCalled();
  });

  it('체험하기 처리 중: 문구가 바뀌고 두 버튼이 잠기며 로그인 버튼 문구는 그대로다', async () => {
    const form = handle({ submitting: true, pendingVia: 'alternate' });
    renderPage(form);
    const trial = screen.getByRole('button', { name: '들어가는 중…' });
    const login = screen.getByRole('button', { name: '로그인' });
    expect(trial).toHaveAttribute('aria-disabled', 'true');
    expect(login).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByLabelText('비밀번호')).toHaveAttribute('readonly');
    await userEvent.click(trial);
    await userEvent.click(login);
    expect(form.submitAlternate).not.toHaveBeenCalled();
    expect(form.submit).not.toHaveBeenCalled();
  });

  it('로그인 처리 중: 체험하기는 잠기고 문구는 그대로다', async () => {
    const form = handle({ submitting: true, pendingVia: 'form' });
    renderPage(form);
    const trial = screen.getByRole('button', { name: '체험하기' });
    expect(trial).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(trial);
    expect(form.submitAlternate).not.toHaveBeenCalled();
  });

  it('체험하기 실패는 폼 위 에러 자리 하나에 보인다', () => {
    renderPage(handle({ formError: ErrorCode.AUTH_RATE_LIMITED }));
    const alerts = screen.getAllByRole('alert');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toHaveTextContent(ErrorCode.AUTH_RATE_LIMITED.message);
  });
});
