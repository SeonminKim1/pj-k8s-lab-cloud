import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AuthLayout } from './AuthLayout';

// 기대 문구는 033 SPEC에서 옮겼다(상수를 다시 읽어 비교하지 않는다).
const INTRO =
  '브라우저에서 바로 여는 JupyterLab 실습 환경이에요. 실행 중인 시간만큼만 초 단위로 요금이 붙어요.';

describe('AuthLayout', () => {
  it('브랜드 줄 → 소개 문장 → 제목 순서로 보인다', () => {
    render(
      <AuthLayout title="로그인">
        <p>폼</p>
      </AuthLayout>,
    );
    const brand = screen.getByText('K8s Lab Console');
    const intro = screen.getByText(INTRO);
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
