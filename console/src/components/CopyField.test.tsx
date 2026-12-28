import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CopyField, type CopyFieldProps } from './CopyField';

function renderField(props: Partial<CopyFieldProps> = {}) {
  const onCopy = vi.fn();
  const view = render(
    <dl>
      <CopyField
        label="접속 URL"
        value={{ kind: 'text', text: 'http://lab1.example/' }}
        buttonName="lab1 접속 URL 복사"
        enabled
        copied={false}
        onCopy={onCopy}
        {...props}
      />
    </dl>,
  );
  return {
    ...view,
    onCopy,
    button: screen.getByRole('button', { name: 'lab1 접속 URL 복사' }),
  };
}

describe('CopyField', () => {
  it('라벨·값과 복사 버튼을 보이고 누르면 onCopy', async () => {
    const { button, onCopy } = renderField();
    expect(screen.getByRole('term')).toHaveTextContent('접속 URL');
    expect(screen.getByRole('definition')).toHaveTextContent(
      'http://lab1.example/',
    );
    expect(button).toHaveTextContent('복사');
    await userEvent.click(button);
    expect(onCopy).toHaveBeenCalledTimes(1);
  });

  it('복사됨이면 글자만 바뀌고 이름은 그대로다', () => {
    const { button } = renderField({ copied: true });
    expect(button).toHaveTextContent('복사됨');
    expect(button).toHaveAccessibleName('lab1 접속 URL 복사');
  });

  it('꺼진 버튼은 복사됨이어도 "복사"로 보인다', () => {
    const { button } = renderField({ copied: true, enabled: false });
    expect(button).toBeDisabled();
    expect(button.textContent).toBe('복사');
  });

  it('가림은 점을 읽지 않고 "화면에 보이지 않아요"로 읽힌다', () => {
    renderField({ value: { kind: 'masked' } });
    const value = screen.getByRole('definition');
    expect(value).toHaveTextContent('화면에 보이지 않아요');
    const dots = value.querySelector('[aria-hidden="true"]:not(svg)');
    expect(dots?.textContent).toBe('•'.repeat(24));
  });

  it('없음 안내는 그 글자를 보인다', () => {
    renderField({ value: { kind: 'empty', text: '실행되면 보여요' } });
    expect(screen.getByRole('definition')).toHaveTextContent('실행되면 보여요');
  });
});
