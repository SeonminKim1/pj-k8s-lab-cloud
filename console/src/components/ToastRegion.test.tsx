import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { Toast } from '../types/toast';
import { ToastRegion, type ToastRegionProps } from './ToastRegion';

function toast(id: number, patch: Partial<Toast> = {}): Toast {
  return {
    id,
    key: `k${id}`,
    tone: 'info',
    title: `문구 ${id}`,
    detail: null,
    action: null,
    ...patch,
  };
}

function renderRegion(toasts: Toast[]) {
  const props: ToastRegionProps = {
    toasts,
    onDismiss: vi.fn(),
    onAction: vi.fn(),
    onHold: vi.fn(),
  };
  const view = render(
    <>
      <ToastRegion {...props} />
      <button type="button">바깥</button>
    </>,
  );
  return { ...view, props };
}

describe('ToastRegion', () => {
  it('토스트가 없어도 status 영역은 그려 두고, 알림 목록은 그리지 않는다', () => {
    renderRegion([]);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(
      screen.queryByRole('region', { name: '알림' }),
    ).not.toBeInTheDocument();
  });

  it('가장 새 토스트를 닫아도 남은 토스트를 다시 알리지 않는다', () => {
    const { rerender, props } = renderRegion([toast(2), toast(1)]);
    const before = screen.getByRole('status').firstElementChild;
    expect(before).toHaveTextContent('문구 2');
    rerender(
      <>
        <ToastRegion {...props} toasts={[toast(1)]} />
        <button type="button">바깥</button>
      </>,
    );
    expect(screen.getByRole('status').firstElementChild).toBe(before);
    rerender(
      <>
        <ToastRegion {...props} toasts={[]} />
        <button type="button">바깥</button>
      </>,
    );
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
  });

  it('같은 문구가 새 id로 오면 새 노드로 바꿔 다시 알린다', () => {
    const { rerender, props } = renderRegion([
      toast(1, { title: '같은 문구' }),
    ]);
    const before = screen.getByRole('status').firstElementChild;
    rerender(
      <>
        <ToastRegion {...props} toasts={[toast(2, { title: '같은 문구' })]} />
        <button type="button">바깥</button>
      </>,
    );
    const after = screen.getByRole('status').firstElementChild;
    expect(after).toHaveTextContent('같은 문구');
    expect(after).not.toBe(before);
  });

  it('status에는 가장 새 토스트의 문구만 넣는다(버튼 글자는 넣지 않는다)', () => {
    renderRegion([
      toast(2, {
        title: 'lab1 중지에 실패했어요',
        detail: '서버에 연결하지 못했어요.',
        tone: 'error',
        action: {
          label: '다시 시도',
          ariaLabel: 'lab1 중지 다시 시도',
          navigates: false,
          run: vi.fn(),
        },
      }),
      toast(1),
    ]);
    expect(screen.getByRole('status')).toHaveTextContent(
      /^lab1 중지에 실패했어요\. 서버에 연결하지 못했어요\.$/,
    );
  });

  it('토스트 순서대로 제목과 설명을 보이고, 종류 글자는 두지 않는다(050)', () => {
    renderRegion([toast(2, { tone: 'error', detail: '설명 2.' }), toast(1)]);
    const region = screen.getByRole('region', { name: '알림' });
    expect(region).toHaveTextContent(/^문구 2설명 2\.×문구 1×$/);
    expect(within(region).getByText('문구 2').tagName).toBe('P');
    expect(within(region).getByText('설명 2.').tagName).toBe('P');
  });

  it('설명이 없으면 제목 줄만 그린다', () => {
    renderRegion([toast(1)]);
    const region = screen.getByRole('region', { name: '알림' });
    expect(within(region).getAllByRole('paragraph')).toHaveLength(1);
  });

  it('다음 동작과 닫기 버튼은 토스트를 넘겨 올린다', async () => {
    const run = vi.fn();
    const item = toast(1, {
      action: {
        label: '사용량 보기',
        ariaLabel: '사용량 보기',
        navigates: true,
        run,
      },
    });
    const { props } = renderRegion([item]);
    await userEvent.click(screen.getByRole('button', { name: '사용량 보기' }));
    expect(props.onAction).toHaveBeenCalledWith(item);
    expect(run).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: '알림 닫기' }));
    expect(props.onDismiss).toHaveBeenCalledWith(item);
  });

  it('다음 동작이 없으면 닫기만 있다', () => {
    renderRegion([toast(1)]);
    expect(
      screen.getAllByRole('button', { name: /알림 닫기|다시 시도|사용량/ }),
    ).toHaveLength(1);
  });

  it('마우스가 올라가고 나가면 hover 멈춤을 켜고 끈다', async () => {
    const user = userEvent.setup();
    const { props } = renderRegion([toast(7)]);
    const card = within(screen.getByRole('region', { name: '알림' })).getByText(
      /문구 7/,
    );
    await user.hover(card);
    expect(props.onHold).toHaveBeenLastCalledWith({
      id: 7,
      reason: 'hover',
      held: true,
    });
    await user.unhover(card);
    expect(props.onHold).toHaveBeenLastCalledWith({
      id: 7,
      reason: 'hover',
      held: false,
    });
  });

  it('초점이 안에 있는 동안 focus 멈춤, 안에서 옮길 때는 풀지 않는다', async () => {
    const user = userEvent.setup();
    const { props } = renderRegion([
      toast(3, {
        action: {
          label: '다시 시도',
          ariaLabel: 'lab1 중지 다시 시도',
          navigates: false,
          run: vi.fn(),
        },
      }),
    ]);
    const onHold = vi.mocked(props.onHold);
    screen.getByRole('button', { name: 'lab1 중지 다시 시도' }).focus();
    expect(onHold).toHaveBeenLastCalledWith({
      id: 3,
      reason: 'focus',
      held: true,
    });
    await user.tab();
    expect(screen.getByRole('button', { name: '알림 닫기' })).toHaveFocus();
    expect(onHold).not.toHaveBeenCalledWith({
      id: 3,
      reason: 'focus',
      held: false,
    });
    await user.tab();
    expect(screen.getByRole('button', { name: '바깥' })).toHaveFocus();
    expect(onHold).toHaveBeenLastCalledWith({
      id: 3,
      reason: 'focus',
      held: false,
    });
  });

  it('토스트는 초점을 가져가지 않는다', () => {
    const { rerender, props } = renderRegion([]);
    screen.getByRole('button', { name: '바깥' }).focus();
    rerender(
      <>
        <ToastRegion {...props} toasts={[toast(1)]} />
        <button type="button">바깥</button>
      </>,
    );
    expect(screen.getByRole('button', { name: '바깥' })).toHaveFocus();
  });
});
