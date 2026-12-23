import { render, screen } from '@testing-library/react';
import { createRef } from 'react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { PageHeader } from './PageHeader';

describe('PageHeader', () => {
  it('한 단계 브레드크럼은 지금 화면만 보이고 링크가 아니다', () => {
    render(
      <MemoryRouter>
        <PageHeader
          breadcrumb={[{ label: 'Workspace', to: '/' }]}
          title="Workspace"
          titleId="t"
        />
      </MemoryRouter>,
    );
    const crumbs = screen.getByRole('navigation', { name: '위치' });
    expect(crumbs).toHaveTextContent('Workspace');
    expect(screen.queryByRole('link')).toBeNull();
    expect(crumbs.querySelector('[aria-current="page"]')).toHaveTextContent(
      'Workspace',
    );
  });

  it('앞 항목은 링크, 마지막 항목은 aria-current', () => {
    render(
      <MemoryRouter>
        <PageHeader
          breadcrumb={[{ label: 'Workspace', to: '/' }, { label: 'lab1' }]}
          title="lab1"
          titleId="t"
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Workspace' })).toHaveAttribute(
      'href',
      '/',
    );
    expect(
      screen
        .getByRole('navigation', { name: '위치' })
        .querySelector('[aria-current="page"]'),
    ).toHaveTextContent('lab1');
  });

  it('제목은 id·ref를 받은 h1이고 초점을 받을 수 있다. 동작 자리에 그린다', () => {
    const ref = createRef<HTMLHeadingElement>();
    render(
      <MemoryRouter>
        <PageHeader
          breadcrumb={[{ label: '사용량' }]}
          title="사용량"
          titleId="usage-title"
          titleRef={ref}
          actions={<button type="button">달 이동</button>}
        />
      </MemoryRouter>,
    );
    const title = screen.getByRole('heading', { level: 1, name: '사용량' });
    expect(title).toHaveAttribute('id', 'usage-title');
    expect(title).toHaveAttribute('tabindex', '-1');
    expect(ref.current).toBe(title);
    expect(screen.getByRole('button', { name: '달 이동' })).toBeInTheDocument();
  });

  it('동작이 없으면 동작 자리를 그리지 않는다', () => {
    render(
      <MemoryRouter>
        <PageHeader
          breadcrumb={[{ label: '사용량' }]}
          title="사용량"
          titleId="t"
        />
      </MemoryRouter>,
    );
    const title = screen.getByRole('heading', { level: 1 });
    expect(title.nextElementSibling).toBeNull();
  });
});
