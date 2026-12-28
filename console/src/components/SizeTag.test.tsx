import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SizeTag } from './SizeTag';

describe('SizeTag', () => {
  it('단계가 있으면 막대(읽지 않음)와 이름을 함께 그리고, 이름만 읽힌다', () => {
    const { container } = render(
      <SizeTag size="medium" level={{ filled: 2, total: 3 }} />,
    );
    const tag = container.firstElementChild as HTMLElement;
    expect(tag).toHaveTextContent(/^medium$/);
    expect(tag.querySelector('[aria-hidden="true"]')).not.toBeNull();
  });

  it('단계를 모르면 막대 없이 이름만', () => {
    const { container } = render(<SizeTag size="old" level={null} />);
    const tag = container.firstElementChild as HTMLElement;
    expect(tag).toHaveTextContent(/^old$/);
    expect(tag.querySelector('[aria-hidden="true"]')).toBeNull();
  });
});
