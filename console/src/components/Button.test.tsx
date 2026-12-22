import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Button } from './Button';

describe('Button', () => {
  it('문구로 찾을 수 있고 type 기본값은 button이다', () => {
    render(<Button>저장</Button>);
    expect(screen.getByRole('button', { name: '저장' })).toHaveAttribute(
      'type',
      'button',
    );
  });

  it('네이티브 속성(type, aria-label)을 그대로 넘긴다', () => {
    render(
      <form>
        <Button type="submit" variant="primary" aria-label="ws-1 삭제">
          삭제
        </Button>
      </form>,
    );
    expect(screen.getByRole('button', { name: 'ws-1 삭제' })).toHaveAttribute(
      'type',
      'submit',
    );
  });

  it('disabled면 누를 수 없다', async () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        중지
      </Button>,
    );
    const button = screen.getByRole('button', { name: '중지' });
    expect(button).toBeDisabled();
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('누르면 onClick이 불린다', async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>시작</Button>);
    await userEvent.click(screen.getByRole('button', { name: '시작' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('ref가 button 요소를 가리킨다', () => {
    const ref = createRef<HTMLButtonElement>();
    render(<Button ref={ref}>만들기</Button>);
    expect(ref.current).toBe(screen.getByRole('button', { name: '만들기' }));
  });
});
