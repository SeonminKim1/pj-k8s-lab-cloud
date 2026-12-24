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
    vi.useFakeTimers();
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
    vi.useFakeTimers();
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

  it('마우스 올리기에는 열리지 않는다', async () => {
    const user = userEvent.setup();
    const { button, region } = renderTip();
    await user.hover(button);
    expect(region).toBeEmptyDOMElement();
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
