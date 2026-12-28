import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { InfoTip } from './InfoTip';

const TEXT = '동시 실행 한도를 넘었어요.';

function renderTip(onRemovedWithFocus?: () => void) {
  const view = render(
    <>
      <InfoTip
        label="lab1 실패 사유"
        text={TEXT}
        onRemovedWithFocus={onRemovedWithFocus}
      />
      <button type="button">다음 버튼</button>
    </>,
  );
  const button = screen.getByRole('button', { name: 'lab1 실패 사유' });
  return { ...view, button, region: screen.getByRole('status') };
}

/** 열고 다음 틱의 채우기까지 기다린다. */
async function openTip(button: HTMLElement): Promise<void> {
  fireEvent.click(button);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/** 버튼과 풍선의 상자를 흉내 낸다(jsdom은 상자가 0이다). */
function mockBoxes(
  button: HTMLElement,
  buttonBox: { x: number; y: number },
  bubble: { width: number; height: number },
): void {
  vi.spyOn(button, 'getBoundingClientRect').mockReturnValue(
    DOMRect.fromRect({ ...buttonBox, width: 30, height: 30 }),
  );
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
    function (this: HTMLElement) {
      return this.parentElement?.getAttribute('role') === 'status'
        ? DOMRect.fromRect(bubble)
        : DOMRect.fromRect();
    },
  );
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('InfoTip', () => {
  it('닫혀 있을 때 읽어 주기 영역은 늘 있고 비어 있다', () => {
    const { button, region } = renderTip();
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).not.toHaveAttribute('aria-controls');
    expect(region).toBeEmptyDOMElement();
    expect(region.id).not.toBe('');
  });

  it('누르면 다음 틱에 문장을 채우고, 초점은 버튼에 둔다', async () => {
    // rAF는 진짜로 둔다(가짜로 바꿨다 되돌리면 jsdom의 rAF가 다시 돌지 않는다).
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { button, region } = renderTip();
    button.focus();
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(button).toHaveAttribute('aria-controls', region.id);
    // 열자마자는 비어 있다(풍선도 아직 그리지 않는다).
    expect(region).toBeEmptyDOMElement();
    act(() => vi.advanceTimersByTime(0));
    expect(region).toHaveTextContent(TEXT);
    expect(button).toHaveFocus();
  });

  it('채우기 전에 닫으면 문장을 넣지 않는다', () => {
    // rAF는 진짜로 둔다(가짜로 바꿨다 되돌리면 jsdom의 rAF가 다시 돌지 않는다).
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { button, region } = renderTip();
    fireEvent.click(button);
    fireEvent.click(button);
    act(() => vi.advanceTimersByTime(0));
    expect(region).toBeEmptyDOMElement();
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('다시 누르면 닫는다', async () => {
    const { button, region } = renderTip();
    await openTip(button);
    fireEvent.click(button);
    expect(region).toBeEmptyDOMElement();
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('Enter·Space로 연다', async () => {
    const user = userEvent.setup();
    const { button, region } = renderTip();
    button.focus();
    await user.keyboard('{Enter}');
    expect(region).toHaveTextContent(TEXT);
    await user.keyboard(' ');
    expect(region).toBeEmptyDOMElement();
  });

  it('Esc는 초점이 어디 있든 닫고, 바깥으로 번지지 않는다', async () => {
    const outer = vi.fn();
    window.addEventListener('keydown', outer);
    const { button, region } = renderTip();
    await openTip(button);
    // 마우스로 연 Safari처럼 초점이 버튼에 없다.
    expect(button).not.toHaveFocus();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(region).toBeEmptyDOMElement();
    expect(outer).not.toHaveBeenCalled();
    window.removeEventListener('keydown', outer);
  });

  it('닫혀 있을 때의 Esc는 건드리지 않는다', () => {
    const outer = vi.fn();
    window.addEventListener('keydown', outer);
    renderTip();
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(outer).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', outer);
  });

  it('바깥을 누르면 닫고, 버튼·풍선을 누르면 닫지 않는다', async () => {
    const { button, region } = renderTip();
    await openTip(button);
    const bubble = region.firstElementChild as HTMLElement;
    fireEvent.pointerDown(bubble);
    fireEvent.pointerDown(button);
    expect(region).toHaveTextContent(TEXT);
    fireEvent.pointerDown(screen.getByRole('button', { name: '다음 버튼' }));
    expect(region).toBeEmptyDOMElement();
  });

  it('Tab으로 초점이 떠나면 닫는다', async () => {
    const user = userEvent.setup();
    const { button, region } = renderTip();
    button.focus();
    await user.keyboard('{Enter}');
    expect(region).toHaveTextContent(TEXT);
    await user.tab();
    expect(region).toBeEmptyDOMElement();
    expect(screen.getByRole('button', { name: '다음 버튼' })).toHaveFocus();
  });

  it.each(['scroll', 'resize'])('%s에 닫는다', async (type) => {
    const { button, region } = renderTip();
    await openTip(button);
    fireEvent(
      type === 'scroll' ? document : window,
      new Event(type, { bubbles: false }),
    );
    expect(region).toBeEmptyDOMElement();
  });

  it('열린 동안 문장이 바뀌면 닫지 않고 바꾼다', async () => {
    const { button, region, rerender } = renderTip();
    await openTip(button);
    rerender(
      <>
        <InfoTip label="lab1 실패 사유" text="실행 이미지를 받지 못했어요." />
        <button type="button">다음 버튼</button>
      </>,
    );
    expect(region).toHaveTextContent('실행 이미지를 받지 못했어요.');
    expect(button).toHaveAttribute('aria-expanded', 'true');
  });

  it('풍선은 버튼 아래 4px, 왼쪽 끝을 버튼에 맞춘다', async () => {
    const { button, region } = renderTip();
    mockBoxes(button, { x: 100, y: 100 }, { width: 200, height: 60 });
    await openTip(button);
    const bubble = region.firstElementChild as HTMLElement;
    expect(bubble.style.top).toBe('134px');
    expect(bubble.style.left).toBe('100px');
  });

  it('오른쪽이 모자라면 화면 오른쪽 끝에서 8px 안쪽에 맞춘다', async () => {
    const { button, region } = renderTip();
    const width = window.innerWidth;
    mockBoxes(button, { x: width - 40, y: 100 }, { width: 280, height: 60 });
    await openTip(button);
    const bubble = region.firstElementChild as HTMLElement;
    expect(bubble.style.left).toBe(`${width - 8 - 280}px`);
  });

  it('아래가 모자라면 (문장이 들어간 높이로 재) 버튼 위로 띄운다', async () => {
    const { button, region } = renderTip();
    const height = window.innerHeight;
    mockBoxes(button, { x: 100, y: height - 40 }, { width: 200, height: 80 });
    await openTip(button);
    const bubble = region.firstElementChild as HTMLElement;
    expect(bubble.style.bottom).toBe('44px');
    expect(bubble.style.top).toBe('');
  });

  it('열린 동안 문장이 바뀌면 바뀐 높이로 다시 잰다', async () => {
    const { button, region, rerender } = renderTip();
    const height = window.innerHeight;
    vi.spyOn(button, 'getBoundingClientRect').mockReturnValue(
      DOMRect.fromRect({ x: 100, y: height - 140, width: 30, height: 30 }),
    );
    // 긴 문장이면 풍선이 높아져 아래에 들어가지 않는다.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(
      function (this: HTMLElement) {
        if (this.parentElement?.getAttribute('role') !== 'status') {
          return DOMRect.fromRect();
        }
        const tall = (this.textContent ?? '').length > TEXT.length;
        return DOMRect.fromRect({ width: 200, height: tall ? 200 : 40 });
      },
    );
    await openTip(button);
    const bubble = (): HTMLElement => region.firstElementChild as HTMLElement;
    expect(bubble().style.top).toBe(`${height - 106}px`);
    rerender(
      <>
        <InfoTip label="lab1 실패 사유" text={`${TEXT} ${TEXT} ${TEXT}`} />
        <button type="button">다음 버튼</button>
      </>,
    );
    expect(bubble().style.bottom).toBe('144px');
    expect(bubble().style.top).toBe('');
  });

  it('열린 동안 폴링으로 행이 움직이면 풍선이 버튼을 따라간다', async () => {
    const { button, region } = renderTip();
    mockBoxes(button, { x: 100, y: 300 }, { width: 200, height: 60 });
    await openTip(button);
    const bubble = region.firstElementChild as HTMLElement;
    expect(bubble.style.top).toBe('334px');
    // 몇 프레임이 지난 뒤에도 계속 따라가는지 본다.
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    // 위 행이 사라져 한 행(55px) 올라갔다.
    vi.spyOn(button, 'getBoundingClientRect').mockReturnValue(
      DOMRect.fromRect({ x: 100, y: 245, width: 30, height: 30 }),
    );
    await act(async () => {
      await new Promise((resolve) => requestAnimationFrame(resolve));
      await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    expect(bubble.style.top).toBe('279px');
  });

  it('위·아래 어디에도 안 들어가면 넓은 쪽에 높이를 묶어 둔다', async () => {
    const { button, region } = renderTip();
    const height = window.innerHeight;
    // 아래가 위보다 넓다.
    mockBoxes(button, { x: 100, y: 100 }, { width: 280, height: height * 2 });
    await openTip(button);
    const bubble = region.firstElementChild as HTMLElement;
    expect(bubble.style.top).toBe('134px');
    expect(bubble.style.maxHeight).toBe(`${height - 134 - 8}px`);
  });

  it('위가 더 넓으면 위로 띄우고 높이를 묶는다', async () => {
    const { button, region } = renderTip();
    const height = window.innerHeight;
    mockBoxes(
      button,
      { x: 100, y: height - 100 },
      { width: 280, height: height * 2 },
    );
    await openTip(button);
    const bubble = region.firstElementChild as HTMLElement;
    expect(bubble.style.bottom).toBe('104px');
    expect(bubble.style.maxHeight).toBe(`${height - 100 - 4 - 8}px`);
  });

  it('풍선 안의 스크롤에는 닫지 않는다', async () => {
    const { button, region } = renderTip();
    await openTip(button);
    fireEvent.scroll(region.firstElementChild as HTMLElement);
    expect(region).toHaveTextContent(TEXT);
  });

  it('초점이 다른 컴포넌트에 있으면 Esc로 닫되 그쪽으로도 보낸다', async () => {
    const outer = vi.fn();
    window.addEventListener('keydown', outer);
    const { button, region } = renderTip();
    await openTip(button);
    const other = screen.getByRole('button', { name: '다음 버튼' });
    other.focus();
    fireEvent.keyDown(other, { key: 'Escape' });
    expect(region).toBeEmptyDOMElement();
    expect(outer).toHaveBeenCalledTimes(1);
    window.removeEventListener('keydown', outer);
  });

  it('초점을 가진 채 사라지면 onRemovedWithFocus를 부른다', () => {
    const onRemoved = vi.fn();
    const { button, rerender } = renderTip(onRemoved);
    button.focus();
    rerender(<button type="button">다음 버튼</button>);
    expect(onRemoved).toHaveBeenCalledTimes(1);
  });

  it('초점이 없을 때 사라지면 부르지 않는다', () => {
    const onRemoved = vi.fn();
    const { rerender } = renderTip(onRemoved);
    rerender(<button type="button">다음 버튼</button>);
    expect(onRemoved).not.toHaveBeenCalled();
  });
});

describe('InfoTip 잠깐 열림(마우스 올리기, 052)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  const mouse = { pointerType: 'mouse' };
  const peekBubble = (): HTMLElement | null =>
    document.querySelector('[data-peek]');

  it('마우스를 올리면 풍선을 보이되 읽히지 않는다(영역 밖, aria-hidden, 초점·aria-expanded 그대로)', () => {
    const { button, region } = renderTip();
    fireEvent.pointerEnter(button, mouse);
    const bubble = peekBubble();
    expect(bubble).toHaveTextContent(TEXT);
    expect(bubble).toHaveAttribute('aria-hidden', 'true');
    expect(region).toBeEmptyDOMElement();
    expect(region).not.toContainElement(bubble);
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).not.toHaveFocus();
  });

  it('터치(가짜 마우스 이벤트 포함)로는 잠깐 열지 않는다', () => {
    const { button } = renderTip();
    fireEvent.pointerEnter(button, { pointerType: 'touch' });
    expect(peekBubble()).toBeNull();
  });

  it('나가고 100ms 뒤 닫는다. 그 안에 버튼이나 풍선으로 돌아오면 남는다', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { button } = renderTip();
    fireEvent.pointerEnter(button, mouse);
    fireEvent.pointerLeave(button, mouse);
    act(() => {
      vi.advanceTimersByTime(99);
    });
    fireEvent.pointerEnter(button, mouse);
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(peekBubble()).not.toBeNull();

    // 버튼에서 풍선 위로 옮긴다.
    fireEvent.pointerLeave(button, mouse);
    fireEvent.pointerEnter(peekBubble() as HTMLElement, mouse);
    act(() => {
      vi.advanceTimersByTime(200);
    });
    expect(peekBubble()).not.toBeNull();

    fireEvent.pointerLeave(peekBubble() as HTMLElement, mouse);
    act(() => {
      vi.advanceTimersByTime(100);
    });
    expect(peekBubble()).toBeNull();
  });

  it('Esc·스크롤·창 크기 변경에 닫는다', () => {
    const { button } = renderTip();
    fireEvent.pointerEnter(button, mouse);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(peekBubble()).toBeNull();

    fireEvent.pointerEnter(button, mouse);
    fireEvent.scroll(window);
    expect(peekBubble()).toBeNull();

    fireEvent.pointerEnter(button, mouse);
    fireEvent(window, new Event('resize'));
    expect(peekBubble()).toBeNull();
  });

  it('잠깐 열린 채 누르면 고정 열림: 읽히고, 마우스가 떠나도 남는다', async () => {
    const { button, region } = renderTip();
    fireEvent.pointerEnter(button, mouse);
    await openTip(button);
    expect(region).toHaveTextContent(TEXT);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(peekBubble()).toBeNull();

    fireEvent.pointerLeave(button, mouse);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 150));
    });
    expect(region).toHaveTextContent(TEXT);
  });

  it('고정 열림을 다시 누르면 닫고, 올려 둔 마우스로 다시 열리지 않는다', async () => {
    const { button, region } = renderTip();
    fireEvent.pointerEnter(button, mouse);
    await openTip(button);
    fireEvent.click(button);
    expect(region).toBeEmptyDOMElement();
    expect(peekBubble()).toBeNull();
  });
});

describe('InfoTip 글자 버튼(textTrigger, 049)', () => {
  function renderText(onRemovedWithFocus?: () => void) {
    const view = render(
      <InfoTip
        label="lab1 실패 사유: 실행 한도 초과"
        text={TEXT}
        textTrigger={{ text: '실행 한도 초과', className: 'failure' }}
        onRemovedWithFocus={onRemovedWithFocus}
      />,
    );
    const button = screen.getByRole('button', {
      name: 'lab1 실패 사유: 실행 한도 초과',
    });
    return { ...view, button };
  }

  it('보이는 글자가 버튼이고 ⓘ 아이콘이 없다. 색 클래스를 붙인다', () => {
    const { button } = renderText();
    expect(button).toHaveTextContent('실행 한도 초과');
    expect(button.querySelector('svg')).toBeNull();
    expect(button).toHaveClass('failure');
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('누르면 같은 규칙으로 열고 Esc로 닫는다', async () => {
    const { button } = renderText();
    await openTip(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('status')).toHaveTextContent(TEXT);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
  });

  it('초점을 가진 채 사라지면 onRemovedWithFocus를 부른다', () => {
    const onRemoved = vi.fn();
    const { button, rerender } = renderText(onRemoved);
    button.focus();
    rerender(<button type="button">다음 버튼</button>);
    expect(onRemoved).toHaveBeenCalledTimes(1);
  });
});
