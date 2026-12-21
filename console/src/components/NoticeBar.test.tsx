import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { NoticeBar } from './NoticeBar';

describe('NoticeBar', () => {
  it('문구가 없어도 status 영역은 남기고 닫기 버튼은 없다', () => {
    render(<NoticeBar message={null} onDismiss={vi.fn()} />);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('같은 영역에 문구를 넣고, 닫기 버튼은 영역 밖에 둔다', async () => {
    const onDismiss = vi.fn();
    const { rerender } = render(
      <NoticeBar message={null} onDismiss={onDismiss} />,
    );
    const region = screen.getByRole('status');

    rerender(<NoticeBar message="안내" onDismiss={onDismiss} />);
    expect(screen.getByRole('status')).toBe(region);
    expect(region).toHaveTextContent(/^안내$/);

    await userEvent.click(screen.getByRole('button', { name: '알림 닫기' }));
    expect(onDismiss).toHaveBeenCalled();
  });

  it('onDismiss가 없으면 닫기 버튼이 없다', () => {
    render(<NoticeBar message="안내" />);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
