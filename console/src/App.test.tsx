import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { App } from './App';

// 첫 화면이 내 정보를 요청하므로 저장소를 가짜로 둔다(실제 네트워크에 붙지 않는다).
vi.mock('./data/sessionRepository', () => ({
  sessionRepository: {
    read: () => ({ accessToken: 'tok', expiresAt: Date.now() + 60_000 }),
    save: vi.fn(),
    clear: vi.fn(),
  },
}));
vi.mock('./data/authRepository', () => ({
  getMe: () => new Promise(() => {}),
}));

// 앱이 import·렌더링되고 첫 화면 제목이 보이는지 확인하는 스모크 테스트.
describe('App', () => {
  it('첫 화면이 렌더링된다', () => {
    render(<App />);
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
  });
});
