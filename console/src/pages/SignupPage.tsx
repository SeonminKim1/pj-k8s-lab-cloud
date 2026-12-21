import type { FormEvent, ReactElement } from 'react';
import { Link } from 'react-router';
import { AuthLayout } from '../components/AuthLayout';
import { FormAlert } from '../components/FormAlert';
import { SubmitButton } from '../components/SubmitButton';
import { TextField } from '../components/TextField';
import { useSignupForm } from '../hooks/useSignupForm';
import styles from './authPage.module.css';

/** 가입 화면(`/signup`). */
export function SignupPage(): ReactElement {
  const { state, refs, edit, submit, showLoginLink } = useSignupForm();
  const { values, fieldError, formError, submitting } = state;

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    submit();
  }

  return (
    <AuthLayout title="가입">
      <form noValidate onSubmit={handleSubmit}>
        {formError !== null && (
          <FormAlert tone="error" message={formError.message}>
            {showLoginLink && (
              <Link className={styles.link} to="/login">
                로그인
              </Link>
            )}
          </FormAlert>
        )}
        <TextField
          label="이메일"
          type="email"
          value={values.email}
          onChange={(value) => edit('email', value)}
          autoComplete="email"
          readOnly={submitting}
          error={fieldError?.field === 'email' ? fieldError.error : null}
          inputRef={refs.email}
        />
        <TextField
          label="비밀번호"
          type="password"
          value={values.password}
          onChange={(value) => edit('password', value)}
          autoComplete="new-password"
          readOnly={submitting}
          error={fieldError?.field === 'password' ? fieldError.error : null}
          hint="8~128자"
          inputRef={refs.password}
        />
        <TextField
          label="비밀번호 확인"
          type="password"
          value={values.passwordConfirm}
          onChange={(value) => edit('passwordConfirm', value)}
          autoComplete="new-password"
          readOnly={submitting}
          error={
            fieldError?.field === 'passwordConfirm' ? fieldError.error : null
          }
          inputRef={refs.passwordConfirm}
        />
        <SubmitButton label="가입하기" busyLabel="가입 중…" busy={submitting} />
      </form>
      <p className={styles.footer}>
        이미 계정이 있나요?{' '}
        <Link className={styles.link} to="/login">
          로그인
        </Link>
      </p>
    </AuthLayout>
  );
}
