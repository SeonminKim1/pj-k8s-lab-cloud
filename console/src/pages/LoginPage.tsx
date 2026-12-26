import { useId, type FormEvent, type ReactElement } from 'react';
import { Link } from 'react-router';
import { AuthLayout } from '../components/AuthLayout';
import { Button } from '../components/Button';
import { FormAlert } from '../components/FormAlert';
import { SubmitButton } from '../components/SubmitButton';
import { TextField } from '../components/TextField';
import { useLoginForm } from '../hooks/useLoginForm';
import styles from './authPage.module.css';

/** 로그인 화면(`/login`). */
export function LoginPage(): ReactElement {
  const { state, refs, edit, submit, submitAlternate } = useLoginForm();
  const { values, fieldError, formError, notice, submitting, pendingVia } =
    state;
  const trialHintId = useId();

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
        <SubmitButton
          label="로그인"
          busyLabel="로그인 중…"
          busy={pendingVia === 'form'}
          locked={pendingVia === 'alternate'}
        />
      </form>
      {/* 체험하기(046 SPEC): 폼 밖에 두어 Enter가 체험하기를 누르지 않는다. 에러는 폼 위 자리 하나에 보인다. */}
      <div className={styles.trial}>
        <p className={styles.divider}>
          <span className={styles.dividerLine} aria-hidden="true" />
          또는
          <span className={styles.dividerLine} aria-hidden="true" />
        </p>
        <Button
          type="button"
          variant="secondary"
          block
          aria-disabled={submitting}
          aria-describedby={trialHintId}
          onClick={() => {
            if (!submitting) submitAlternate();
          }}
        >
          {pendingVia === 'alternate' ? '들어가는 중…' : '체험하기'}
        </Button>
        <p id={trialHintId} className={styles.trialHint}>
          가입 없이 공용 체험 계정으로 들어가요. 방문자 모두가 workspace 1개를
          함께 써요.
        </p>
      </div>
      <p className={styles.footer}>
        계정이 없나요?{' '}
        <Link className={styles.link} to="/signup">
          가입하기
        </Link>
      </p>
    </AuthLayout>
  );
}
