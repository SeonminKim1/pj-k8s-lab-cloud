import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { RowActions } from '../types/workspace';
import { WorkspaceActions } from './WorkspaceActions';

function renderActions(actions: RowActions) {
  const handlers = {
    onOpen: vi.fn(),
    onStart: vi.fn(),
    onStop: vi.fn(),
    onDeleteRequest: vi.fn(),
    menuButtonRef: vi.fn(),
  };
  render(<WorkspaceActions name="lab1" actions={actions} {...handlers} />);
  return handlers;
}

describe('WorkspaceActions', () => {
  it('열기가 주 버튼이고 메뉴에 중지·삭제', async () => {
    const user = userEvent.setup();
    const handlers = renderActions({
      primary: { action: 'open', availability: 'enabled' },
      menu: [
        { action: 'stop', availability: 'enabled' },
        { action: 'delete', availability: 'enabled' },
      ],
    });
    const open = screen.getByRole('button', {
      name: 'lab1 JupyterLab 열기, 새 탭',
    });
    // 무엇을 어디에 여는지 글자로 보인다(037 SPEC "열기 버튼"). `↗`는 이름에 들지 않는다.
    expect(open).toHaveTextContent('JupyterLab 열기↗');
    await user.click(open);
    expect(handlers.onOpen).toHaveBeenCalledWith('lab1');

    await user.click(screen.getByRole('button', { name: 'lab1 동작 더 보기' }));
    await user.click(screen.getByRole('menuitem', { name: 'lab1 중지' }));
    expect(handlers.onStop).toHaveBeenCalledWith('lab1');

    await user.click(screen.getByRole('button', { name: 'lab1 동작 더 보기' }));
    await user.click(screen.getByRole('menuitem', { name: 'lab1 삭제' }));
    expect(handlers.onDeleteRequest).toHaveBeenCalledWith('lab1');
  });

  it('시작이 주 버튼일 때 꺼져 있으면 누를 수 없다', async () => {
    const user = userEvent.setup();
    const handlers = renderActions({
      primary: { action: 'start', availability: 'disabled' },
      menu: [{ action: 'delete', availability: 'disabled' }],
    });
    const start = screen.getByRole('button', { name: 'lab1 시작' });
    expect(start).toBeDisabled();
    await user.click(start);
    expect(handlers.onStart).not.toHaveBeenCalled();
  });

  it('⋯ 버튼 요소를 알린다', () => {
    const handlers = renderActions({
      primary: { action: 'open', availability: 'enabled' },
      menu: [],
    });
    expect(handlers.menuButtonRef).toHaveBeenCalledWith(
      screen.getByRole('button', { name: 'lab1 동작 더 보기' }),
    );
  });
});
