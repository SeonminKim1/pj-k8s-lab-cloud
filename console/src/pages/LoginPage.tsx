import type { FormEvent, ReactElement } from 'react';
import { Link } from 'react-router';
import { AuthLayout } from '../components/AuthLayout';
import { FormAlert } from '../components/FormAlert';
import { SubmitButton } from '../components/SubmitButton';
import { TextField } from '../components/TextField';
import { useLoginForm } from '../hooks/useLoginForm';
import styles from './authPage.module.css';

/** 로그인 화면(`/login`). */
export function LoginPage(): ReactElement {
  const { state, refs, edit, submit } = useLoginForm();
  const { values, fieldError, formError, notice, submitting } = state;

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    submit();
  }

  return (
    <AuthLayout title="로그인">
      {notice !== null && <FormAlert tone="info" message={notice.message} />}
      <form noValidate onSubmit={handleSubmit}>
        {formError !== null && (
          <FormAlert tone="error" message={formError.message} />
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
          autoComplete="current-password"
          readOnly={submitting}
          error={fieldError?.field === 'password' ? fieldError.error : null}
          inputRef={refs.password}
        />
        <SubmitButton label="로그인" busyLabel="로그인 중…" busy={submitting} />
      </form>
      <p className={styles.footer}>
        계정이 없나요?{' '}
        <Link className={styles.link} to="/signup">
          가입하기
        </Link>
      </p>
    </AuthLayout>
  );
}
