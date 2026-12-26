import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { workspaceMenuCurrent } from '../lib/workspaceDetail';
import { AppSidebar, type AppSidebarProps } from './AppSidebar';

function renderSidebar(patch: Partial<AppSidebarProps> = {}, path = '/') {
  const props: AppSidebarProps = {
    id: 'sidebar',
    open: false,
    load: 'ready',
    summary: { total: 0, running: 0, pricePerHour: 0 },
    quota: { status: 'loading' },
    onRetrySummary: vi.fn(),
    workspaceMenuCurrent: workspaceMenuCurrent(path),
    ...patch,
  };
  render(
    <MemoryRouter initialEntries={[path]}>
      <AppSidebar {...props} />
    </MemoryRouter>,
  );
  return props;
}

function summaryPanel(): HTMLElement {
  return screen.getByRole('region', { name: '실행 현황' });
}

describe('메뉴', () => {
  it('지금 화면의 메뉴에 aria-current를 붙인다. Workspace는 목록·상세에서만', () => {
    renderSidebar({}, '/usage');
    expect(
      screen.getByRole('complementary', { name: '사이드바' }),
    ).toHaveAttribute('id', 'sidebar');
    expect(screen.getByRole('link', { name: '사용량' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByRole('link', { name: 'Workspace' })).not.toHaveAttribute(
      'aria-current',
    );
  });

  it('요금 화면이면 "요금" 메뉴를 지금 화면으로 표시한다(사용량 아래)', () => {
    renderSidebar({}, '/pricing');
    const pricing = screen.getByRole('link', { name: '요금' });
    expect(pricing).toHaveAttribute('aria-current', 'page');
    expect(pricing).toHaveAttribute('href', '/pricing');
    expect(screen.getByRole('link', { name: '사용량' })).not.toHaveAttribute(
      'aria-current',
    );
    const links = screen
      .getByRole('navigation', { name: '메뉴' })
      .querySelectorAll('a');
    expect([...links].map((link) => link.textContent)).toEqual([
      'Workspace',
      '사용량',
      '요금',
    ]);
  });

  it('상세 화면에서도 Workspace 메뉴를 지금 화면으로 표시한다(aria-current=true)', () => {
    renderSidebar({}, '/workspaces/lab1');
    expect(screen.getByRole('link', { name: 'Workspace' })).toHaveAttribute(
      'aria-current',
      'true',
    );
  });

  it('Workspace 메뉴에는 개수를 보이지 않는다(요약 패널의 전체 개수 줄과 같은 값이라)', () => {
    renderSidebar({ summary: { total: 3, running: 0, pricePerHour: 0 } });
    const link = screen.getByRole('link', { name: 'Workspace' });
    expect(link).toHaveTextContent(/^Workspace$/);
    expect(link).toHaveAttribute('aria-current', 'page');
  });
});

describe('요약 패널', () => {
  it('처음 불러오는 중이면 실행 줄·개수를 비운다', () => {
    renderSidebar({ load: 'loading' });
    expect(summaryPanel()).toHaveTextContent(/^실행 현황$/);
    expect(screen.getByRole('link', { name: 'Workspace' })).toHaveTextContent(
      /^Workspace$/,
    );
  });

  it('처음 불러오기 실패면 안내와 다시 시도. 누르면 올린다', async () => {
    const props = renderSidebar({ load: 'failed' });
    expect(summaryPanel()).toHaveTextContent('현황을 불러오지 못했어요');
    expect(summaryPanel()).not.toHaveTextContent('Workspace');
    expect(screen.getByRole('link', { name: 'Workspace' })).toHaveTextContent(
      /^Workspace$/,
    );
    await userEvent.click(
      screen.getByRole('button', { name: '실행 현황 다시 시도' }),
    );
    expect(props.onRetrySummary).toHaveBeenCalledTimes(1);
  });

  it('실행 중이 없으면 "과금 중인 workspace 없음"', () => {
    renderSidebar({ summary: { total: 2, running: 0, pricePerHour: 0 } });
    expect(summaryPanel()).toHaveTextContent('과금 중인 workspace 없음');
    expect(summaryPanel()).toHaveTextContent('Workspace 2');
  });

  it('실행 중이고 단가를 모두 알면 개수와 시간당 요금', () => {
    renderSidebar({ summary: { total: 3, running: 2, pricePerHour: 1200 } });
    expect(summaryPanel()).toHaveTextContent('실행 중 2개 · 시간당 1,200원');
    expect(summaryPanel()).toHaveTextContent('Workspace 3');
  });

  const READY_QUOTA = {
    status: 'ready',
    quota: {
      workspaces: { used: 9, limit: 10 },
      cpuMillicores: { used: 500, limit: 2000 },
      memoryBytes: { used: 1024 ** 3, limit: 4 * 1024 ** 3 },
    },
  } as const;

  it('쿼터를 받으면 Workspace·CPU·메모리 세 줄("사용량 / 한도")이 실행 줄보다 앞이다', () => {
    renderSidebar({
      summary: { total: 9, running: 0, pricePerHour: 0 },
      quota: READY_QUOTA,
    });
    expect(summaryPanel()).toHaveTextContent(
      /^실행 현황Workspace 9 \/ 10CPU 0\.5 \/ 2 vCPU메모리 1 \/ 4 GiB과금 중인 workspace 없음$/,
    );
    expect(summaryPanel().querySelectorAll('[data-reached]')).toHaveLength(6);
  });

  it('한도에 닿은 줄만 숫자와 막대가 주의 상태다', () => {
    renderSidebar({
      quota: {
        status: 'ready',
        quota: {
          ...READY_QUOTA.quota,
          cpuMillicores: { used: 2000, limit: 2000 },
        },
      },
    });
    const reached = [
      ...summaryPanel().querySelectorAll('[data-reached="true"]'),
    ];
    // CPU 줄의 글자와 막대 둘.
    expect(reached).toHaveLength(2);
    expect(reached[0]).toHaveTextContent('CPU 2 / 2 vCPU');
  });

  it('쿼터를 받고 목록을 불러오는 중이면 세 줄만(실행 줄 없음)', () => {
    renderSidebar({ load: 'loading', quota: READY_QUOTA });
    expect(summaryPanel()).toHaveTextContent(
      /^실행 현황Workspace 9 \/ 10CPU 0\.5 \/ 2 vCPU메모리 1 \/ 4 GiB$/,
    );
  });

  it('쿼터를 받고 목록이 실패면 세 줄과 실패 문구·다시 시도', () => {
    renderSidebar({ load: 'failed', quota: READY_QUOTA });
    expect(summaryPanel()).toHaveTextContent('메모리 1 / 4 GiB');
    expect(summaryPanel()).toHaveTextContent('현황을 불러오지 못했어요');
    expect(
      screen.getByRole('button', { name: '실행 현황 다시 시도' }),
    ).toBeInTheDocument();
  });

  it.each([
    { status: 'loading' } as const,
    { status: 'notReady' } as const,
    { status: 'failed' } as const,
  ])('쿼터가 %o면 목록 기준 "Workspace N"(한도·막대 없음)', (quota) => {
    renderSidebar({
      summary: { total: 3, running: 0, pricePerHour: 0 },
      quota,
    });
    expect(summaryPanel()).toHaveTextContent('Workspace 3');
    expect(summaryPanel()).not.toHaveTextContent('/');
    expect(summaryPanel()).not.toHaveTextContent('CPU');
    expect(summaryPanel()).not.toHaveTextContent('메모리');
  });

  it('쿼터가 없고 목록도 처음 불러오는 중이면 전체 개수 줄은 비어 있다', () => {
    renderSidebar({ load: 'loading' });
    expect(summaryPanel()).not.toHaveTextContent('Workspace');
  });

  it('단가를 모르는 것이 있으면 개수만', () => {
    renderSidebar({ summary: { total: 3, running: 2, pricePerHour: null } });
    expect(summaryPanel()).toHaveTextContent('실행 중 2개');
    expect(summaryPanel()).not.toHaveTextContent('시간당');
  });

  it('"실행 현황" 제목이 초점 대상이고, 카드 안에 사용량 보기 링크는 없다', () => {
    const ref = createRef<HTMLHeadingElement>();
    renderSidebar({ summaryTitleRef: ref });
    const title = screen.getByRole('heading', { level: 2, name: '실행 현황' });
    expect(ref.current).toBe(title);
    expect(title).toHaveAttribute('tabindex', '-1');
    expect(
      screen.queryByRole('link', { name: '사용량 보기' }),
    ).not.toBeInTheDocument();
  });

  it('요약은 role="status"가 아니다(폴링마다 읽지 않는다)', () => {
    renderSidebar({ summary: { total: 1, running: 1, pricePerHour: 100 } });
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('계정', () => {
  it('사이드바에는 계정 줄이 없다(상단바 계정 메뉴로 옮김, 037)', () => {
    renderSidebar();
    const aside = screen.getByRole('complementary', { name: '사이드바' });
    expect(aside).not.toHaveTextContent('로그아웃');
    expect(
      screen.queryByRole('button', { name: '로그아웃' }),
    ).not.toBeInTheDocument();
  });
});

describe('장식', () => {
  it('메뉴 아이콘과 실행 표시 점은 화면 읽기에서 숨긴다', () => {
    renderSidebar({ summary: { total: 1, running: 1, pricePerHour: 100 } });
    const nav = screen.getByRole('navigation', { name: '메뉴' });
    const svgs = nav.querySelectorAll('svg');
    expect(svgs).toHaveLength(3);
    for (const svg of svgs) expect(svg).toHaveAttribute('aria-hidden', 'true');
  });
});

describe('좁은 화면', () => {
  it('펼침 상태를 data-open으로 CSS에 넘긴다', () => {
    renderSidebar({ open: true });
    expect(
      screen.getByRole('complementary', { name: '사이드바' }),
    ).toHaveAttribute('data-open', 'true');
  });

  it('사이드바 안에서 누른 키를 올린다', async () => {
    const onKeyDown = vi.fn();
    renderSidebar({ open: true, onKeyDown });
    screen.getByRole('link', { name: '사용량' }).focus();
    await userEvent.keyboard('{Escape}');
    expect(onKeyDown).toHaveBeenCalledTimes(1);
  });
});
