import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { WorkspaceCapacityGuide } from './WorkspaceCapacityGuide';

describe('WorkspaceCapacityGuide', () => {
  it('제목으로 이름 붙은 영역이고 읽어 주기 영역(status)이 아니다', () => {
    render(
      <WorkspaceCapacityGuide
        guide={{
          summary: ['Workspace 1개'],
          capacity: { kind: 'message', text: '아직 확인하지 못했어요.' },
        }}
      />,
    );
    const region = screen.getByRole('region', { name: '알아 두기' });
    expect(
      within(region).getByRole('heading', { level: 2, name: '알아 두기' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('구분자 "·"는 읽지 않고 크기별 개수는 굵게 보인다', () => {
    const { container } = render(
      <WorkspaceCapacityGuide
        guide={{
          summary: ['Workspace 3 / 10개', '실행 중 1개'],
          capacity: {
            kind: 'sizes',
            parts: ['small 3개', 'large 0개'],
            remaining: '남은 동시 실행 한도 1.5 vCPU · 3 GiB 기준이에요.',
          },
        }}
      />,
    );
    const dots = container.querySelectorAll('[aria-hidden="true"]');
    expect([...dots].map((d) => d.textContent)).toEqual([' ·', ' ·']);
    expect(screen.getByText('small 3개')).toBeInTheDocument();
    expect(
      screen.getByText('남은 동시 실행 한도 1.5 vCPU · 3 GiB 기준이에요.'),
    ).toBeInTheDocument();
  });

  it('규칙 세 줄은 SPEC 문구 그대로다', () => {
    render(
      <WorkspaceCapacityGuide
        guide={{
          summary: ['Workspace 1개'],
          capacity: {
            kind: 'full',
            text: '지금은 더 실행할 수 없어요. 실행 중인 workspace를 중지하면 자리가 생겨요.',
            remaining: '남은 동시 실행 한도 0 vCPU · 0 MiB 기준이에요.',
          },
        }}
      />,
    );
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(
      [
        '준비가 끝나 접속할 수 있는 동안만 초 단위로 과금돼요. 중지 중이면 완전히 멈출 때까지 과금돼요.',
        '오래 쓰지 않으면 자동으로 중지돼요. 다시 시작하면 이어서 쓸 수 있어요.',
        '중지해도 파일은 남고 보관 요금은 없어요. 삭제하면 파일도 함께 지워져요.',
      ],
    );
    expect(
      screen.getByText(
        '지금은 더 실행할 수 없어요. 실행 중인 workspace를 중지하면 자리가 생겨요.',
      ),
    ).toBeInTheDocument();
  });
});
