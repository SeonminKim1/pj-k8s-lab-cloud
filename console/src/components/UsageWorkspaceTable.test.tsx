import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { UsageWorkspace } from '../types/usage';
import { UsageWorkspaceTable } from './UsageWorkspaceTable';

function item(name: string, amount: string): UsageWorkspace {
  return {
    name,
    firstDate: '2026-12-02',
    lastDate: '2026-12-02',
    usageMs: 60_000,
    amount,
  };
}

function shareCells(): HTMLElement[] {
  return within(screen.getByRole('table'))
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell')[4]!);
}

describe('UsageWorkspaceTable(053 비중)', () => {
  it('비중 칸은 % 글자가 읽히고 막대는 장식이다', () => {
    render(
      <UsageWorkspaceTable
        total="1000.00"
        workspaces={[item('a', '625.25'), item('b', '4.99'), item('c', '0.00')]}
      />,
    );
    const [a, b, c] = shareCells();
    expect(a).toHaveTextContent('63%');
    expect(b).toHaveTextContent('1% 미만');
    expect(c).toHaveTextContent('0%');
    const bar = a!.querySelector('[aria-hidden="true"]');
    expect(bar).not.toBeNull();
    expect(bar!.textContent).toBe('');
  });

  it('합계가 0원이면 "—"이고 막대가 없다', () => {
    render(
      <UsageWorkspaceTable total="0.00" workspaces={[item('a', '0.00')]} />,
    );
    const [cell] = shareCells();
    expect(cell).toHaveTextContent('—');
    expect(cell!.querySelector('[aria-hidden="true"]')).toBeNull();
  });

  it('표는 이름 붙은 스크롤 영역 안에 있다', () => {
    render(
      <UsageWorkspaceTable total="1.00" workspaces={[item('a', '1.00')]} />,
    );
    expect(
      screen.getByRole('region', { name: 'workspace별 합계 표' }),
    ).toContainElement(screen.getByRole('table'));
  });
});
