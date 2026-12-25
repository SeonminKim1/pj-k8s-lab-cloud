import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AuthLayout } from './AuthLayout';

// 기대 문구는 043 SPEC에서 옮겼다(상수를 다시 읽어 비교하지 않는다). 두 문장 사이는 줄바꿈이다.
const INTRO_FIRST = '나만의 JupyterLab 실습 환경을 클릭 한 번으로.';
const INTRO_SECOND = '오래 쓰지 않으면 알아서 멈춰서 요금이 새지 않아요.';
const INTRO = new RegExp(`^${INTRO_FIRST.replace('.', '\\.')}`);

describe('AuthLayout', () => {
  it('브랜드 줄 → 소개 문장 → 제목 순서로 보인다', () => {
    render(
      <AuthLayout title="로그인">
        <p>폼</p>
      </AuthLayout>,
    );
    const brand = screen.getByText('K8s Lab Console');
    const intro = screen.getByText(INTRO);
    expect(intro).toHaveTextContent(`${INTRO_FIRST}${INTRO_SECOND}`, {
      normalizeWhitespace: false,
    });
    expect(intro.querySelector('br')).not.toBeNull();
    expect(intro).not.toHaveTextContent(/\d+분/);
    const title = screen.getByRole('heading', { level: 1, name: '로그인' });
    expect(
      brand.compareDocumentPosition(intro) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      intro.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('브랜드 줄을 끄면 소개 문장도 없다', () => {
    render(
      <AuthLayout title="K8s Lab Console" showBrand={false}>
        <p>폼</p>
      </AuthLayout>,
    );
    expect(screen.queryByText(INTRO)).not.toBeInTheDocument();
  });
});
