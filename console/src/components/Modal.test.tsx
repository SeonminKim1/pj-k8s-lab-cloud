import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { StrictMode, useRef, type ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Modal } from './Modal';

function WithInput({ onClose }: { onClose: () => void }): ReactElement {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <Modal title="workspace 삭제" onClose={onClose} initialFocusRef={inputRef}>
      <label>
        이름
        <input ref={inputRef} />
      </label>
    </Modal>
  );
}

function dialog(): HTMLElement {
  return screen.getByRole('dialog', { name: 'workspace 삭제' });
}

describe('Modal', () => {
  it('마운트하면 열리고 제목이 이름이 된다', () => {
    render(<WithInput onClose={vi.fn()} />);
    expect(dialog()).toHaveAttribute('open');
    expect(
      screen.getByRole('heading', { level: 2, name: 'workspace 삭제' }),
    ).toBeInTheDocument();
  });

  it('열 때 초점 ref에 초점을 준다', () => {
    render(<WithInput onClose={vi.fn()} />);
    expect(screen.getByRole('textbox', { name: '이름' })).toHaveFocus();
  });

  it('StrictMode에서도 한 번만 연다(이미 열렸으면 showModal을 부르지 않는다)', () => {
    render(
      <StrictMode>
        <WithInput onClose={vi.fn()} />
      </StrictMode>,
    );
    expect(dialog()).toHaveAttribute('open');
  });

  it('닫기 버튼은 onClose', async () => {
    const onClose = vi.fn();
    render(<WithInput onClose={onClose} />);
    await userEvent.click(screen.getByRole('button', { name: '닫기' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('Esc(cancel)는 직접 닫지 않고 onClose로 올린다', () => {
    const onClose = vi.fn();
    render(<WithInput onClose={onClose} />);
    const cancel = new Event('cancel', { cancelable: true });
    fireEvent(dialog(), cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(dialog()).toHaveAttribute('open');
  });

  it('막을 수 없는 close도 onClose로 올린다', () => {
    const onClose = vi.fn();
    render(<WithInput onClose={onClose} />);
    (dialog() as HTMLDialogElement).close();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
