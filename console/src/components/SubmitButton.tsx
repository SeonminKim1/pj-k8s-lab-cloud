import type { ReactElement } from 'react';
import { Button } from './Button';

export type SubmitButtonProps = {
  label: string;
  busyLabel: string;
  busy: boolean;
  /** 처리 중이 아니어도 누를 수 없을 때(예: 고를 크기를 아직 받지 못함). 문구는 `label` 그대로다. */
  locked?: boolean;
};

/**
 * 폼 제출 버튼. 처리 중·잠김에는 `aria-disabled`로 잠그고 클릭 제출(Enter의 암묵 제출 포함)을 막는다.
 * `disabled`를 쓰지 않는 것은 초점이 페이지 밖으로 빠져 키보드 유저가 위치를 잃기 때문이다.
 * 모양은 `Button`(`primary`, 가로 채움)이 정한다.
 */
export function SubmitButton({
  label,
  busyLabel,
  busy,
  locked = false,
}: SubmitButtonProps): ReactElement {
  const blocked = busy || locked;
  return (
    <Button
      type="submit"
      variant="primary"
      block
      aria-disabled={blocked}
      onClick={(event) => {
        if (blocked) event.preventDefault();
      }}
    >
      {busy ? busyLabel : label}
    </Button>
  );
}
