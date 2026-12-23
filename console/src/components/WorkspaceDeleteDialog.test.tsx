import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { WorkspaceDeleteDialog } from './WorkspaceDeleteDialog';

function renderDialog(canDelete = true) {
  const onConfirm = vi.fn();
  const onClose = vi.fn();
  render(
    <WorkspaceDeleteDialog
      name="lab1"
      size="small"
      canDelete={canDelete}
      onConfirm={onConfirm}
      onClose={onClose}
    />,
  );
  const input = screen.getByRole('textbox', {
    name: '확인을 위해 lab1을(를) 입력하세요',
  });
  const del = screen.getByRole('button', { name: 'lab1 삭제' });
  return { onConfirm, onClose, input, del };
}

describe('WorkspaceDeleteDialog', () => {
  it('제목·대상·경고를 보이고 열면 입력칸에 초점', () => {
    const { input } = renderDialog();
    expect(
      screen.getByRole('dialog', { name: 'workspace 삭제' }),
    ).toBeVisible();
    expect(screen.getByText('lab1')).toBeInTheDocument();
    expect(screen.getByText('small')).toBeInTheDocument();
    expect(screen.getByText(/되돌릴 수 없어요/)).toBeInTheDocument();
    expect(input).toHaveFocus();
  });

  it('이름과 정확히 같을 때만 삭제가 켜진다', async () => {
    const { input, del, onConfirm } = renderDialog();
    expect(del).toBeDisabled();
    await userEvent.type(input, 'LAB1');
    expect(del).toBeDisabled();
    await userEvent.clear(input);
    await userEvent.type(input, 'lab1 ');
    expect(del).toBeDisabled();
    await userEvent.clear(input);
    await userEvent.type(input, 'lab1');
    expect(del).toBeEnabled();
    await userEvent.click(del);
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('켜졌을 때 Enter로 누른다. 꺼졌을 때 Enter는 아무것도 안 한다', async () => {
    const { input, onConfirm } = renderDialog();
    await userEvent.type(input, 'lab{Enter}');
    expect(onConfirm).not.toHaveBeenCalled();
    await userEvent.type(input, '1{Enter}');
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('붙여 넣기를 허용한다', async () => {
    const { input, del } = renderDialog();
    await userEvent.click(input);
    await userEvent.paste('lab1');
    expect(del).toBeEnabled();
  });

  it('삭제할 수 없는 상태면 이름이 맞아도 꺼지고 안내를 보인다', async () => {
    const { input, del, onConfirm } = renderDialog(false);
    expect(
      screen.getByText('지금은 삭제할 수 없는 상태예요.'),
    ).toBeInTheDocument();
    await userEvent.type(input, 'lab1{Enter}');
    expect(del).toBeDisabled();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('취소·닫기는 onClose만 부른다(Esc는 Modal 테스트)', async () => {
    const { onClose, onConfirm } = renderDialog();
    await userEvent.click(screen.getByRole('button', { name: '취소' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('button', { name: '닫기' }));
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
