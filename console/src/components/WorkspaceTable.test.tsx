import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type {
  RowActions,
  WorkspaceSort,
  WorkspaceTableRow,
} from '../types/workspace';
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
    size: {
      name: 'small',
      level: { filled: 1, total: 3 },
      spec: '0.5 vCPU · 1 GiB',
    },
    status: 'running',
    hint: null,
    logo: 'jupyter',
    createdAt: {
      relative: '3일 전',
      exact: '2026-12-01 09:30',
      iso: '2026-12-01T00:30:00.000Z',
    },
    monthUsage: { amount: '1,820.35원', detail: '18시간 12분' },
    actions: RUNNING_ACTIONS,
    ...patch,
  };
}

/** 이름이 `Link`라 라우터 안에서 그린다. */
function wrapper({ children }: { children: ReactNode }): ReactNode {
  return <MemoryRouter>{children}</MemoryRouter>;
}

/** 기본 정렬(만든 시각 최신순). */
const DEFAULT_SORT: WorkspaceSort = { column: 'created', direction: 'desc' };

function renderTable(
  rows: WorkspaceTableRow[],
  sort: WorkspaceSort = DEFAULT_SORT,
) {
  const handlers = {
    sort,
    usageColumnLabel: '12월 사용',
    onSortChange: vi.fn(),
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
        .map((th) => th.textContent?.trim()),
    ).toEqual([
      '이름',
      '상태',
      '인스턴스 유형',
      '12월 사용',
      '만든 시각',
      '동작',
    ]);
    expect(within(table).getByRole('rowheader')).toHaveTextContent('lab1');
  });

  it('스크롤 영역은 키보드 초점을 받는 region이다', () => {
    renderTable([row()]);
    const region = screen.getByRole('region', { name: 'workspace 목록 표' });
    expect(region).toHaveAttribute('tabIndex', '0');
  });

  it('행에 상태·크기·이번 달 사용·만든 시각을 보인다', () => {
    renderTable([row()]);
    const cells = screen.getAllByRole('cell');
    expect(cells.map((cell) => cell.textContent)).toEqual([
      '실행 중',
      'small 0.5 vCPU · 1 GiB',
      '1,820.35원 18시간 12분',
      // 정확한 시각은 화면 읽기용 숨긴 글자다(049).
      '3일 전, 2026-12-01 09:30',
      '열기⋯',
    ]);
  });

  it('만든 시각은 상대 시각이고, 정확한 시각은 숨긴 글자와 툴팁으로 준다(title 없음, 049)', () => {
    renderTable([row()]);
    const time = screen.getByText('3일 전');
    expect(time.tagName).toBe('TIME');
    expect(time).not.toHaveAttribute('title');
    expect(time).toHaveAttribute('dateTime', '2026-12-01T00:30:00.000Z');
    // 키보드로 닿아 툴팁을 연다.
    expect(time).toHaveAttribute('tabIndex', '0');
    expect(time).toHaveTextContent('3일 전, 2026-12-01 09:30');
  });

  it('만든 시각에 마우스를 올리면 정확한 시각 툴팁이 바로 뜬다', () => {
    renderTable([row()]);
    fireEvent.pointerEnter(screen.getByText('3일 전'));
    const tooltip = document.querySelector('[data-tooltip]');
    expect(tooltip).toHaveTextContent('2026-12-01 09:30');
    expect(tooltip).toHaveAttribute('aria-hidden', 'true');
  });

  it('이름은 잘렸을 때만 전체 이름 툴팁', () => {
    renderTable([row({ name: 'a-very-long-workspace-name-123' })]);
    const link = screen.getByRole('link', {
      name: 'a-very-long-workspace-name-123',
    });
    fireEvent.pointerEnter(link);
    expect(document.querySelector('[data-tooltip]')).toBeNull();

    fireEvent.pointerLeave(link);
    Object.defineProperty(link, 'scrollWidth', { value: 300 });
    Object.defineProperty(link, 'clientWidth', { value: 140 });
    fireEvent.pointerEnter(link);
    expect(document.querySelector('[data-tooltip]')).toHaveTextContent(
      'a-very-long-workspace-name-123',
    );
  });

  it('열 맞춤: 상태·동작은 가운데, 금액은 오른쪽(머리와 칸이 같다)', () => {
    renderTable([row()]);
    const heads = screen.getAllByRole('columnheader');
    const cells = screen.getAllByRole('cell');
    expect(heads[1].className).toBe(cells[0].className);
    expect(heads[5].className).toBe(cells[4].className);
    expect(heads[1].className).not.toBe(heads[2].className);
    expect(cells[2].className).toMatch(heads[3].className);
  });

  it('Jupyter 로고는 이름 앞의 장식이고 이름 링크에 들지 않는다', () => {
    renderTable([row(), row({ name: 'lab2', logo: null })]);
    const [first, second] = screen.getAllByRole('rowheader');
    const logo = first.querySelector('img');
    expect(logo).toHaveAttribute('alt', '');
    expect(logo?.getAttribute('src')).toMatch(/jupyter-logomark/);
    expect(
      within(first).getByRole('link', { name: 'lab1' }),
    ).not.toContainElement(logo);
    // 로고 없는 종류는 이름만 있다.
    expect(second.querySelector('img')).toBeNull();
  });

  it('크기 목록을 모르면 크기 칸은 이름만', () => {
    renderTable([row({ size: { name: 'small', level: null, spec: null } })]);
    expect(screen.getAllByRole('cell')[1]).toHaveTextContent(/^small$/);
  });

  it.each([
    [{ amount: '—', detail: null }, '—'],
    [{ amount: '0.00원', detail: '0분' }, '0.00원 0분'],
    [{ amount: '—', detail: '사용량 화면에서 확인' }, '— 사용량 화면에서 확인'],
  ])('이번 달 사용 칸 %o', (monthUsage, text) => {
    renderTable([row({ monthUsage })]);
    expect(screen.getAllByRole('cell')[2]).toHaveTextContent(text, {
      normalizeWhitespace: false,
    });
  });

  it('실패는 상태 칸에 배지와 짧은 사유 버튼(ⓘ 없음), 이름 칸은 이름만', async () => {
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
    // 배지와 사유는 따로 있고(줄이 나뉜다) 가운뎃점은 없다(041). 글자로 이으면 공백 하나로 띄운다.
    expect(status).toHaveTextContent(/^실패 실행 한도 초과$/);
    expect(within(status).getByText('실패')).not.toHaveTextContent(
      '실행 한도 초과',
    );
    expect(within(status).queryByText('·')).not.toBeInTheDocument();
    // 짧은 사유 글자 자체가 버튼이고, 이름에 그 글자가 붙는다(049).
    const button = within(status).getByRole('button', {
      name: 'lab1 실패 사유: 실행 한도 초과',
    });
    expect(button).toHaveTextContent(/^실행 한도 초과$/);
    expect(button.querySelector('svg')).toBeNull();
    await userEvent.click(button);
    expect(within(status).getByRole('status')).toHaveTextContent(
      '한도를 넘었어요.',
    );
  });

  it('유휴 자동 중지는 "자동 중지" 버튼(이름에 이미 들어 있어 그대로), 풍선은 036 문구', async () => {
    renderTable([row({ status: 'stopped', hint: { kind: 'idle' } })]);
    const status = screen.getAllByRole('cell')[0];
    expect(status).toHaveTextContent(/^중지됨 자동 중지$/);
    const button = within(status).getByRole('button', {
      name: 'lab1 자동 중지 안내',
    });
    expect(button).toHaveTextContent(/^자동 중지$/);
    await userEvent.click(button);
    expect(within(status).getByRole('status')).toHaveTextContent(
      '오래 쓰지 않아 자동으로 중지했어요.',
    );
  });

  it('안내가 없으면 배지만 있고 ⓘ도 없다', () => {
    renderTable([row({ status: 'stopped' })]);
    expect(screen.getAllByRole('cell')[0]).toHaveTextContent(/^중지됨$/);
    expect(
      within(screen.getAllByRole('cell')[0]).queryByRole('status'),
    ).not.toBeInTheDocument();
  });

  it('탭 순서: 이름 → 사유 버튼 → 만든 시각 → 주 버튼', async () => {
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
      screen.getByRole('button', { name: 'lab1 실패 사유: 기타 오류' }),
    ).toHaveFocus();
    await user.tab();
    expect(screen.getByText('3일 전')).toHaveFocus();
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
        sort={DEFAULT_SORT}
        usageColumnLabel="12월 사용"
        onSortChange={vi.fn()}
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
      sort: DEFAULT_SORT,
      usageColumnLabel: '12월 사용',
      onSortChange: vi.fn(),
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

  it('크기 칸: 막대는 읽지 않고 이름·사양만 읽는다', () => {
    renderTable([row()]);
    const cell = screen.getAllByRole('cell')[1];
    const bars = cell.querySelector('[aria-hidden="true"]');
    expect(bars?.children).toHaveLength(3);
    expect(cell).toHaveTextContent(/^small 0\.5 vCPU · 1 GiB$/);
  });

  // 머리 이름에 ⓘ 이름이 함께 붙는지("12월 사용 이번 달 사용 안내", SPEC)는 jsdom 계산이 브라우저와 달라
  // 실제 브라우저 접근성 트리로 확인한다(implement.md T5). 여기서는 구조만 본다.
  it('"{M}월 사용" 머리: 정렬 버튼 뒤 ⓘ, 누르면 안내 문장', async () => {
    renderTable([row()], { column: 'usage', direction: 'desc' });
    const header = screen.getAllByRole('columnheader')[3];
    expect(header).toHaveAttribute('aria-sort', 'descending');
    const [sortButton, tip] = within(header).getAllByRole('button');
    expect(sortButton).toHaveAccessibleName('12월 사용');
    expect(tip).toHaveAccessibleName('이번 달 사용 안내');
    await userEvent.click(tip);
    expect(within(header).getByRole('status')).toHaveTextContent(
      '이번 달 사용 시간과 금액이에요. 몇 분 늦게 반영돼요.',
    );
    expect(header).not.toHaveTextContent('UTC');
  });

  describe('정렬 머리(040)', () => {
    it('이름·상태·이번 달 사용·만든 시각 머리만 버튼이고 이름은 열 이름 그대로', () => {
      renderTable([row()]);
      const table = screen.getByRole('table', { name: 'workspace 목록' });
      const headers = within(table).getAllByRole('columnheader');
      expect(
        headers.map(
          (th) => within(th).queryAllByRole('button')[0]?.textContent ?? null,
        ),
      ).toEqual(['이름', '상태', null, '12월 사용', '만든 시각', null]);
    });

    it('기본 정렬이면 만든 시각에만 aria-sort descending', () => {
      renderTable([row()]);
      const sorted = screen
        .getAllByRole('columnheader')
        .filter((th) => th.hasAttribute('aria-sort'));
      expect(sorted).toHaveLength(1);
      expect(sorted[0]).toHaveTextContent('만든 시각');
      expect(sorted[0]).toHaveAttribute('aria-sort', 'descending');
    });

    it('정렬된 열을 따라 aria-sort가 옮겨 간다', () => {
      renderTable([row()], { column: 'status', direction: 'asc' });
      expect(
        screen.getByRole('columnheader', { name: '상태' }),
      ).toHaveAttribute('aria-sort', 'ascending');
      expect(
        screen.getByRole('columnheader', { name: '만든 시각' }),
      ).not.toHaveAttribute('aria-sort');
    });

    it('머리를 누르면(클릭·Enter·Space) 그 열로 onSortChange', async () => {
      const user = userEvent.setup();
      const { onSortChange } = renderTable([row()]);
      await user.click(screen.getByRole('button', { name: '12월 사용' }));
      expect(onSortChange).toHaveBeenLastCalledWith('usage');
      screen.getByRole('button', { name: '이름' }).focus();
      await user.keyboard('{Enter}');
      expect(onSortChange).toHaveBeenLastCalledWith('name');
      screen.getByRole('button', { name: '상태' }).focus();
      await user.keyboard(' ');
      expect(onSortChange).toHaveBeenLastCalledWith('status');
      expect(screen.getByRole('button', { name: '상태' })).toHaveFocus();
    });
  });
});
