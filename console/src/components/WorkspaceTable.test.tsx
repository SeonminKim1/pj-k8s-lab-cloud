import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { RowActions, WorkspaceTableRow } from '../types/workspace';
import { WorkspaceTable } from './WorkspaceTable';

const RUNNING_ACTIONS: RowActions = {
  primary: { action: 'open', availability: 'enabled' },
  menu: [
    { action: 'stop', availability: 'enabled' },
    { action: 'delete', availability: 'enabled' },
  ],
};

function row(patch: Partial<WorkspaceTableRow> = {}): WorkspaceTableRow {
  return {
    name: 'lab1',
    size: 'small',
    status: 'running',
    hint: null,
    createdAtText: '2026-12-01 09:30',
    price: { kind: 'perHour', price: 1200 },
    actions: RUNNING_ACTIONS,
    ...patch,
  };
}

/** 이름이 `Link`라 라우터 안에서 그린다. */
function wrapper({ children }: { children: ReactNode }): ReactNode {
  return <MemoryRouter>{children}</MemoryRouter>;
}

function renderTable(rows: WorkspaceTableRow[]) {
  const handlers = {
    onOpen: vi.fn(),
    onStart: vi.fn(),
    onStop: vi.fn(),
    onDeleteRequest: vi.fn(),
    registerName: vi.fn(),
    registerMenu: vi.fn(),
  };
  const view = render(<WorkspaceTable rows={rows} {...handlers} />, {
    wrapper,
  });
  return { ...handlers, ...view };
}

describe('WorkspaceTable', () => {
  it('표 구조: 숨긴 caption, 열 머리, 이름은 행 머리', () => {
    renderTable([row()]);
    const table = screen.getByRole('table', { name: 'workspace 목록' });
    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['이름', '상태', '크기', '요금', '만든 시각', '동작']);
    expect(within(table).getByRole('rowheader')).toHaveTextContent('lab1');
  });

  it('스크롤 영역은 키보드 초점을 받는 region이다', () => {
    renderTable([row()]);
    const region = screen.getByRole('region', { name: 'workspace 목록 표' });
    expect(region).toHaveAttribute('tabIndex', '0');
  });

  it('행에 상태·크기·요금·만든 시각을 보인다', () => {
    renderTable([row()]);
    const cells = screen.getAllByRole('cell');
    expect(cells.map((cell) => cell.textContent)).toEqual([
      '실행 중',
      'small',
      '시간당 1,200원',
      '2026-12-01 09:30',
      'JupyterLab 열기↗⋯',
    ]);
  });

  it.each([
    [{ kind: 'none' } as const, '—'],
    [{ kind: 'free' } as const, '과금 없음'],
    [{ kind: 'freeKeepFiles' } as const, '과금 없음 · 파일 보존'],
    [
      { kind: 'perHourPending', price: 300 } as const,
      '시간당 300원준비되면 과금',
    ],
  ])('요금 칸 %o', (price, text) => {
    renderTable([row({ price })]);
    expect(screen.getAllByRole('cell')[2]).toHaveTextContent(text, {
      normalizeWhitespace: false,
    });
  });

  it('실패는 상태 칸에 배지·짧은 사유·ⓘ, 이름 칸은 이름만', async () => {
    renderTable([
      row({
        status: 'failed',
        hint: {
          kind: 'failure',
          short: '실행 한도 초과',
          text: '한도를 넘었어요.',
        },
      }),
    ]);
    expect(screen.getByRole('rowheader')).toHaveTextContent(/^lab1$/);
    const status = screen.getAllByRole('cell')[0];
    expect(status).toHaveTextContent('실패·실행 한도 초과');
    // 가운뎃점은 읽지 않는다.
    expect(within(status).getByText('·')).toHaveAttribute(
      'aria-hidden',
      'true',
    );
    await userEvent.click(
      within(status).getByRole('button', { name: 'lab1 실패 사유' }),
    );
    expect(within(status).getByRole('status')).toHaveTextContent(
      '한도를 넘었어요.',
    );
  });

  it('유휴 자동 중지는 "자동 중지"와 ⓘ, 풍선은 036 문구', async () => {
    renderTable([row({ status: 'stopped', hint: { kind: 'idle' } })]);
    const status = screen.getAllByRole('cell')[0];
    expect(status).toHaveTextContent('중지됨·자동 중지');
    await userEvent.click(
      within(status).getByRole('button', { name: 'lab1 자동 중지 안내' }),
    );
    expect(within(status).getByRole('status')).toHaveTextContent(
      '오래 쓰지 않아 자동으로 중지했어요.',
    );
  });

  it('안내가 없으면 배지만 있고 ⓘ도 없다', () => {
    renderTable([row({ status: 'stopped' })]);
    expect(screen.getAllByRole('cell')[0]).toHaveTextContent(/^중지됨$/);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('ⓘ는 배지 다음, 동작 열의 주 버튼 앞 탭 순서', async () => {
    const user = userEvent.setup();
    renderTable([
      row({
        status: 'failed',
        hint: {
          kind: 'failure',
          short: '기타 오류',
          text: '알 수 없는 이유로 실패했어요.',
        },
      }),
    ]);
    screen.getByRole('link', { name: 'lab1' }).focus();
    await user.tab();
    expect(
      screen.getByRole('button', { name: 'lab1 실패 사유' }),
    ).toHaveFocus();
    await user.tab();
    expect(
      screen.getByRole('button', { name: 'lab1 JupyterLab 열기, 새 탭' }),
    ).toHaveFocus();
  });

  it('desired running이면 열기를 누르면 onOpen', async () => {
    const { onOpen } = renderTable([row()]);
    await userEvent.click(
      screen.getByRole('button', { name: 'lab1 JupyterLab 열기, 새 탭' }),
    );
    expect(onOpen).toHaveBeenCalledWith('lab1');
  });

  it('desired stopped이면 시작이 주 버튼이고 메뉴는 삭제만', async () => {
    const { onStart } = renderTable([
      row({
        status: 'stopped',
        actions: {
          primary: { action: 'start', availability: 'enabled' },
          menu: [{ action: 'delete', availability: 'enabled' }],
        },
      }),
    ]);
    expect(
      screen.queryByRole('button', { name: /열기/ }),
    ).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'lab1 시작' }));
    expect(onStart).toHaveBeenCalledWith('lab1');
    await userEvent.click(
      screen.getByRole('button', { name: 'lab1 동작 더 보기' }),
    );
    expect(
      screen.getAllByRole('menuitem').map((item) => item.textContent),
    ).toEqual(['삭제']);
  });

  it('꺼진 주 버튼·메뉴 항목은 누를 수 없다', async () => {
    const { onOpen, onDeleteRequest } = renderTable([
      row({
        status: 'unknown',
        actions: {
          primary: { action: 'open', availability: 'disabled' },
          menu: [{ action: 'delete', availability: 'disabled' }],
        },
      }),
    ]);
    const open = screen.getByRole('button', {
      name: 'lab1 JupyterLab 열기, 새 탭',
    });
    expect(open).toBeDisabled();
    await userEvent.click(open);
    expect(onOpen).not.toHaveBeenCalled();
    await userEvent.click(
      screen.getByRole('button', { name: 'lab1 동작 더 보기' }),
    );
    const del = screen.getByRole('menuitem', { name: 'lab1 삭제' });
    await userEvent.click(del);
    expect(onDeleteRequest).not.toHaveBeenCalled();
  });

  it('메뉴의 중지·삭제는 이름과 함께 콜백을 부른다', async () => {
    const { onStop, onDeleteRequest } = renderTable([row()]);
    const more = screen.getByRole('button', { name: 'lab1 동작 더 보기' });
    await userEvent.click(more);
    await userEvent.click(screen.getByRole('menuitem', { name: 'lab1 중지' }));
    expect(onStop).toHaveBeenCalledWith('lab1');
    await userEvent.click(more);
    await userEvent.click(screen.getByRole('menuitem', { name: 'lab1 삭제' }));
    expect(onDeleteRequest).toHaveBeenCalledWith('lab1');
  });

  it('이름은 상세 링크다(이름을 경로에 맞게 인코딩)', () => {
    renderTable([row(), row({ name: 'a b' })]);
    expect(screen.getByRole('link', { name: 'lab1' })).toHaveAttribute(
      'href',
      '/workspaces/lab1',
    );
    expect(screen.getByRole('link', { name: 'a b' })).toHaveAttribute(
      'href',
      '/workspaces/a%20b',
    );
  });

  it('이름 요소와 메뉴 버튼을 이름별로 알리고, 행이 사라지면 null', () => {
    const { registerName, registerMenu, rerender } = renderTable([
      row(),
      row({ name: 'lab2' }),
    ]);
    const nameEl = screen.getByRole('link', { name: 'lab2' });
    expect(registerName).toHaveBeenCalledWith('lab2', nameEl);
    expect(registerMenu).toHaveBeenCalledWith(
      'lab2',
      screen.getByRole('button', { name: 'lab2 동작 더 보기' }),
    );
    registerName.mockClear();
    registerMenu.mockClear();
    rerender(
      <WorkspaceTable
        rows={[row()]}
        onOpen={vi.fn()}
        onStart={vi.fn()}
        onStop={vi.fn()}
        onDeleteRequest={vi.fn()}
        registerName={registerName}
        registerMenu={registerMenu}
      />,
    );
    expect(registerName).toHaveBeenCalledWith('lab2', null);
    expect(registerMenu).toHaveBeenCalledWith('lab2', null);
  });

  it('행이 그대로면 다시 그려도 null을 올리지 않는다(폴링)', () => {
    const handlers = {
      onOpen: vi.fn(),
      onStart: vi.fn(),
      onStop: vi.fn(),
      onDeleteRequest: vi.fn(),
      registerName: vi.fn(),
      registerMenu: vi.fn(),
    };
    const { rerender } = render(
      <WorkspaceTable rows={[row()]} {...handlers} />,
      { wrapper },
    );
    handlers.registerName.mockClear();
    handlers.registerMenu.mockClear();
    rerender(
      <WorkspaceTable rows={[row({ status: 'stopping' })]} {...handlers} />,
    );
    expect(handlers.registerName).not.toHaveBeenCalledWith('lab1', null);
    expect(handlers.registerMenu).not.toHaveBeenCalledWith('lab1', null);
  });
});
