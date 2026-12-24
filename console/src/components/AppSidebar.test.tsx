import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ErrorCode } from '../errors/AppError';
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
    user: { status: 'ready', user: { id: 'u1', email: 'me@example.com' } },
    onRetryUser: vi.fn(),
    onLogout: vi.fn(),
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
    expect(summaryPanel()).toHaveTextContent(/^실행 현황사용량 보기$/);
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
    expect(summaryPanel()).toHaveTextContent('Workspace 2개');
  });

  it('실행 중이고 단가를 모두 알면 개수와 시간당 요금', () => {
    renderSidebar({ summary: { total: 3, running: 2, pricePerHour: 1200 } });
    expect(summaryPanel()).toHaveTextContent('실행 중 2개 · 시간당 1,200원');
    expect(summaryPanel()).toHaveTextContent('Workspace 3개');
  });

  it('쿼터를 받으면 전체 개수 줄이 "사용량 / 한도 Workspace"가 된다', () => {
    renderSidebar({
      summary: { total: 3, running: 0, pricePerHour: 0 },
      quota: {
        status: 'ready',
        quota: {
          workspaces: { used: 9, limit: 10 },
          cpuMillicores: { used: 0, limit: 2000 },
          memoryBytes: { used: 0, limit: 4 },
        },
      },
    });
    expect(summaryPanel()).toHaveTextContent('9 / 10 Workspace');
    expect(summaryPanel()).not.toHaveTextContent('Workspace 3개');
  });

  it.each([
    { status: 'loading' } as const,
    { status: 'notReady' } as const,
    { status: 'failed' } as const,
  ])('쿼터가 %o면 목록 기준 "Workspace N개"', (quota) => {
    renderSidebar({
      summary: { total: 3, running: 0, pricePerHour: 0 },
      quota,
    });
    expect(summaryPanel()).toHaveTextContent('Workspace 3개');
    expect(summaryPanel()).not.toHaveTextContent('/');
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

  it('"실행 현황" 제목이 초점 대상이고, 사용량 보기 링크가 있다', () => {
    const ref = createRef<HTMLHeadingElement>();
    renderSidebar({ summaryTitleRef: ref });
    const title = screen.getByRole('heading', { level: 2, name: '실행 현황' });
    expect(ref.current).toBe(title);
    expect(title).toHaveAttribute('tabindex', '-1');
    expect(screen.getByRole('link', { name: '사용량 보기' })).toHaveAttribute(
      'href',
      '/usage',
    );
  });

  it('요약은 role="status"가 아니다(폴링마다 읽지 않는다)', () => {
    renderSidebar({ summary: { total: 1, running: 1, pricePerHour: 100 } });
    expect(screen.queryByRole('status')).toBeNull();
  });
});

describe('계정', () => {
  it('이메일(전체는 title)과 로그아웃', async () => {
    const props = renderSidebar();
    expect(screen.getByText('me@example.com')).toHaveAttribute(
      'title',
      'me@example.com',
    );
    await userEvent.click(screen.getByRole('button', { name: '로그아웃' }));
    expect(props.onLogout).toHaveBeenCalledTimes(1);
  });

  it('불러오는 중이면 이메일 자리를 비우고 로그아웃은 누를 수 있다', () => {
    renderSidebar({ user: { status: 'loading' } });
    expect(screen.queryByText('me@example.com')).toBeNull();
    expect(screen.getByRole('button', { name: '로그아웃' })).toBeEnabled();
  });

  it('실패면 "내 정보 다시 시도"', async () => {
    const props = renderSidebar({
      user: { status: 'error', error: ErrorCode.NETWORK_ERROR },
    });
    await userEvent.click(
      screen.getByRole('button', { name: '내 정보 다시 시도' }),
    );
    expect(props.onRetryUser).toHaveBeenCalledTimes(1);
  });
});

describe('장식', () => {
  it('메뉴 아이콘과 실행 표시 점은 화면 읽기에서 숨긴다', () => {
    renderSidebar({ summary: { total: 1, running: 1, pricePerHour: 100 } });
    const nav = screen.getByRole('navigation', { name: '메뉴' });
    const svgs = nav.querySelectorAll('svg');
    expect(svgs).toHaveLength(2);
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
