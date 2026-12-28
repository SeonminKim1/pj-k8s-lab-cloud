import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SpecText } from './SpecText';

describe('SpecText', () => {
  it('값과 단위를 한 칸 띄워 함께 읽힌다', () => {
    const { container } = render(
      <SpecText value={{ value: '0.5', unit: 'vCPU' }} />,
    );
    expect(container).toHaveTextContent('0.5 vCPU');
  });

  it('모르면 —', () => {
    const { container } = render(<SpecText value={null} />);
    expect(container.textContent).toBe('—');
  });
});
