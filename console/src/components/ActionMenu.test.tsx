import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ActionMenu, type ActionMenuItem } from './ActionMenu';

function items(
  patch: Partial<Record<'stop' | 'delete', Partial<ActionMenuItem>>> = {},
): ActionMenuItem[] {
  return [
    {
      key: 'stop',
      label: '중지',
      ariaLabel: 'lab1 중지',
      disabled: false,
      onSelect: vi.fn(),
      ...patch.stop,
    },
    {
      key: 'delete',
      label: '삭제',
      ariaLabel: 'lab1 삭제',
      disabled: false,
      danger: true,
      onSelect: vi.fn(),
      ...patch.delete,
    },
  ];
}

function renderMenu(menuItems = items()) {
  let registered: HTMLButtonElement | null = null;
  const buttonRef = (element: HTMLButtonElement | null): void => {
    registered = element;
  };
  const view = render(
    <>
      <ActionMenu
        label="lab1 동작 더 보기"
        items={menuItems}
        buttonRef={buttonRef}
      />
      <button type="button">다음 버튼</button>
    </>,
  );
  const button = screen.getByRole('button', { name: 'lab1 동작 더 보기' });
  return { ...view, button, registered: () => registered, menuItems };
}

/** 버튼 상자를 흉내 낸다(jsdom은 상자가 0이다). */
function placeButton(button: HTMLElement, x: number, y: number): void {
  vi.spyOn(button, 'getBoundingClientRect').mockReturnValue(
    DOMRect.fromRect({ x, y, width: 30, height: 30 }),
  );
}

/** 실제 프레임 두 번을 기다린다. */
async function nextFrames(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await new Promise((resolve) => requestAnimationFrame(resolve));
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ActionMenu', () => {
  it('닫혀 있을 때 메뉴 버튼은 aria-haspopup·aria-expanded를 가진다', () => {
    const { button, registered } = renderMenu();
    expect(button).toHaveAttribute('aria-haspopup', 'menu');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(registered()).toBe(button);
  });

  it('누르면 메뉴가 열리고 첫 켜진 항목에 초점이 간다', async () => {
    const user = userEvent.setup();
    const { button } = renderMenu(items({ stop: { disabled: true } }));
    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    const menu = screen.getByRole('menu', { name: 'lab1 동작 더 보기' });
    expect(button).toHaveAttribute('aria-controls', menu.id);
    expect(screen.getByRole('menuitem', { name: 'lab1 삭제' })).toHaveFocus();
  });

  it('모두 꺼졌으면 첫 항목에 초점, 꺼진 항목은 aria-disabled이고 골라도 아무것도 하지 않는다', async () => {
    const user = userEvent.setup();
    const menuItems = items({
      stop: { disabled: true },
      delete: { disabled: true },
    });
    const { button } = renderMenu(menuItems);
    await user.click(button);
    const stop = screen.getByRole('menuitem', { name: 'lab1 중지' });
    expect(stop).toHaveFocus();
    expect(stop).toHaveAttribute('aria-disabled', 'true');
    await user.click(stop);
    expect(menuItems[0].onSelect).not.toHaveBeenCalled();
    expect(screen.getByRole('menu')).toBeInTheDocument();
  });

  it('위·아래 화살표는 끝에서 돌아가고 Home·End로 처음·끝', async () => {
    const user = userEvent.setup();
    const { button } = renderMenu();
    await user.click(button);
    const [stop, del] = screen.getAllByRole('menuitem');
    await user.keyboard('{ArrowDown}');
    expect(del).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(stop).toHaveFocus();
    await user.keyboard('{ArrowUp}');
    expect(del).toHaveFocus();
    await user.keyboard('{Home}');
    expect(stop).toHaveFocus();
    await user.keyboard('{End}');
    expect(del).toHaveFocus();
  });

  it('닫힌 버튼에서 아래 화살표는 첫 항목, 위 화살표는 마지막 항목으로 연다', async () => {
    const user = userEvent.setup();
    const { button } = renderMenu();
    button.focus();
    await user.keyboard('{ArrowUp}');
    expect(screen.getByRole('menuitem', { name: 'lab1 삭제' })).toHaveFocus();
    await user.keyboard('{Escape}');
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'lab1 중지' })).toHaveFocus();
  });

  it('Esc는 닫고 메뉴 버튼으로 초점을 돌린다', async () => {
    const user = userEvent.setup();
    const { button } = renderMenu();
    await user.click(button);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('항목을 고르면 닫고 버튼으로 초점을 준 뒤 onSelect를 부른다', async () => {
    const user = userEvent.setup();
    const menuItems = items();
    const focusInSelect = vi.fn();
    menuItems[1].onSelect = () => focusInSelect(document.activeElement);
    const { button } = renderMenu(menuItems);
    await user.click(button);
    await user.click(screen.getByRole('menuitem', { name: 'lab1 삭제' }));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(focusInSelect).toHaveBeenCalledWith(button);
  });

  it('Enter로도 고른다', async () => {
    const user = userEvent.setup();
    const menuItems = items();
    const { button } = renderMenu(menuItems);
    await user.click(button);
    await user.keyboard('{Enter}');
    expect(menuItems[0].onSelect).toHaveBeenCalledTimes(1);
  });

  it('Tab은 닫기만 한다', async () => {
    const user = userEvent.setup();
    const { button } = renderMenu();
    await user.click(button);
    await user.tab();
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('바깥을 누르면 닫는다(버튼으로 초점을 옮기지 않는다)', async () => {
    const user = userEvent.setup();
    const { button } = renderMenu();
    await user.click(button);
    await user.click(screen.getByRole('button', { name: '다음 버튼' }));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '다음 버튼' })).toHaveFocus();
  });

  it('메뉴 버튼을 다시 누르면 닫는다', async () => {
    const user = userEvent.setup();
    const { button } = renderMenu();
    await user.click(button);
    await user.click(button);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('바깥 스크롤·창 크기 변경에 닫는다', async () => {
    const user = userEvent.setup();
    const { button } = renderMenu();
    await user.click(button);
    fireEvent.scroll(document.body);
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    await user.click(button);
    fireEvent(window, new Event('resize'));
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('아래 자리가 모자라면 버튼 위로 띄운다', async () => {
    const user = userEvent.setup();
    const { button } = renderMenu();
    const height = window.innerHeight;
    vi.spyOn(button, 'getBoundingClientRect').mockReturnValue(
      DOMRect.fromRect({ x: 200, y: height - 40, width: 30, height: 30 }),
    );
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: HTMLElement) {
        // 위치를 잡는 상자는 `role="menu"`를 바로 담은 바깥 상자다(머리가 있으면 그 높이도 들어간다).
        return this.querySelector(':scope > [role="menu"]') !== null
          ? DOMRect.fromRect({ width: 140, height: 80 })
          : DOMRect.fromRect();
      },
    );
    await user.click(button);
    const popup = screen.getByRole('menu').parentElement;
    expect(popup?.style.bottom).toBe('44px');
    expect(popup?.style.top).toBe('');
    vi.restoreAllMocks();
  });

  it('열린 동안 항목의 켜짐이 바뀌면 바로 반영하고 초점은 그대로 둔다', async () => {
    const user = userEvent.setup();
    const { button, rerender } = renderMenu();
    await user.click(button);
    const stop = screen.getByRole('menuitem', { name: 'lab1 중지' });
    expect(stop).toHaveFocus();
    rerender(
      <>
        <ActionMenu
          label="lab1 동작 더 보기"
          items={items({ stop: { disabled: true } })}
        />
        <button type="button">다음 버튼</button>
      </>,
    );
    expect(screen.getByRole('menuitem', { name: 'lab1 중지' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByRole('menuitem', { name: 'lab1 중지' })).toHaveFocus();
  });

  it('열린 동안 초점이 있던 항목이 사라지면 닫고 버튼으로 초점', async () => {
    const user = userEvent.setup();
    const { button, rerender } = renderMenu();
    await user.click(button);
    expect(screen.getByRole('menuitem', { name: 'lab1 중지' })).toHaveFocus();
    rerender(
      <>
        <ActionMenu label="lab1 동작 더 보기" items={items().slice(1)} />
        <button type="button">다음 버튼</button>
      </>,
    );
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });

  it('열린 동안 켜짐만 바뀌면 그대로 열려 있다', async () => {
    const user = userEvent.setup();
    const { button, rerender } = renderMenu();
    await user.click(button);
    rerender(
      <>
        <ActionMenu
          label="lab1 동작 더 보기"
          items={items({ stop: { disabled: true } })}
        />
        <button type="button">다음 버튼</button>
      </>,
    );
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'lab1 중지' })).toHaveFocus();
  });

  describe('버튼 자리가 바뀌면 닫기(040)', () => {
    it('열린 동안 버튼이 옮겨지면 닫고, 메뉴 안 초점은 버튼으로', async () => {
      const user = userEvent.setup();
      const { button } = renderMenu();
      placeButton(button, 500, 300);
      await user.click(button);
      await nextFrames();
      expect(screen.getByRole('menu')).toBeInTheDocument();
      // 위 행이 사라져 한 행 올라갔다.
      placeButton(button, 500, 245);
      await nextFrames();
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
      expect(button).toHaveFocus();
    });

    it('1px 미만 차이는 그대로 둔다', async () => {
      const user = userEvent.setup();
      const { button } = renderMenu();
      placeButton(button, 500, 300);
      await user.click(button);
      placeButton(button, 500.5, 300.5);
      await nextFrames();
      expect(screen.getByRole('menu')).toBeInTheDocument();
    });

    it('초점이 메뉴 밖에 있었으면 옮기지 않는다', async () => {
      const user = userEvent.setup();
      const { button } = renderMenu();
      placeButton(button, 500, 300);
      await user.click(button);
      const other = screen.getByRole('button', { name: '다음 버튼' });
      act(() => other.focus());
      placeButton(button, 520, 300);
      await nextFrames();
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
      expect(other).toHaveFocus();
    });

    it('닫힌 동안에는 프레임마다 재지 않는다', async () => {
      const user = userEvent.setup();
      const { button } = renderMenu();
      placeButton(button, 500, 300);
      await user.click(button);
      await user.keyboard('{Escape}');
      const spy = vi.spyOn(window, 'requestAnimationFrame');
      await nextFrames();
      // nextFrames가 부른 두 번만 있다.
      expect(spy).toHaveBeenCalledTimes(2);
    });
  });

  describe('버튼 내용·머리·설명(계정 메뉴)', () => {
    function renderAccount(header?: string) {
      render(
        <>
          <p id="me">me@example.com</p>
          <ActionMenu
            label="계정 메뉴"
            trigger={<svg data-testid="person" aria-hidden="true" />}
            buttonSize="icon"
            header={header}
            describedBy="me"
            items={items()}
          />
        </>,
      );
      return screen.getByRole('button', { name: '계정 메뉴' });
    }

    it('버튼 안에 받은 내용을 그리고 설명을 단다', () => {
      const button = renderAccount('me@example.com');
      expect(button).toContainElement(screen.getByTestId('person'));
      expect(button).not.toHaveTextContent('⋯');
      expect(button).toHaveAccessibleDescription('me@example.com');
    });

    it('머리는 menu 바깥이라 항목 이동에 끼지 않는다', async () => {
      const user = userEvent.setup();
      const button = renderAccount('긴-이메일@example.com');
      await user.click(button);
      const menu = screen.getByRole('menu', { name: '계정 메뉴' });
      const header = screen.getByText('긴-이메일@example.com');
      expect(menu).not.toContainElement(header);
      expect(screen.getAllByRole('menuitem')).toHaveLength(2);
      expect(screen.getByRole('menuitem', { name: 'lab1 중지' })).toHaveFocus();
      await user.keyboard('{ArrowUp}');
      expect(screen.getByRole('menuitem', { name: 'lab1 삭제' })).toHaveFocus();
    });

    it('머리를 눌러도 닫히지 않고 초점은 항목에 남아 키보드가 계속 된다', async () => {
      const user = userEvent.setup();
      const button = renderAccount('me2@example.com');
      await user.click(button);
      await user.click(screen.getByText('me2@example.com'));
      expect(screen.getByRole('menu')).toBeInTheDocument();
      expect(screen.getByRole('menuitem', { name: 'lab1 중지' })).toHaveFocus();
      await user.keyboard('{Escape}');
      expect(screen.queryByRole('menu')).not.toBeInTheDocument();
      expect(button).toHaveFocus();
    });

    it('머리를 주지 않으면 머리가 없다(⋯ 메뉴)', async () => {
      const user = userEvent.setup();
      const { button } = renderMenu();
      await user.click(button);
      const popup = screen.getByRole('menu').parentElement;
      expect(popup?.children).toHaveLength(1);
    });
  });
});
