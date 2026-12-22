import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { DisplayStatus } from '../types/workspace';
import { StatusBadge } from './StatusBadge';

const CASES: [DisplayStatus, string][] = [
  ['running', '실행 중'],
  ['pending', '준비 중'],
  ['starting', '시작 중'],
  ['stopping', '중지 중'],
  ['stopped', '중지됨'],
  ['failed', '실패'],
  ['deleting', '삭제 중'],
  ['unknown', '알 수 없음'],
];

describe('StatusBadge', () => {
  it.each(CASES)(
    '%s는 문구 "%s"만 읽히고 앞 표시는 숨긴다',
    (status, label) => {
      const { container } = render(<StatusBadge status={status} />);
      const badge = screen.getByText(label);
      expect(badge).toHaveTextContent(new RegExp(`^${label}$`));
      const hidden = container.querySelectorAll('[aria-hidden="true"]');
      expect(hidden).toHaveLength(1);
      expect(hidden[0]).toBeEmptyDOMElement();
    },
  );
});
