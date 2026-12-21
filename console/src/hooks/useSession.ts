import { useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { sessionRepository } from '../data/sessionRepository';
import type { Session } from '../types/auth';

/** 로그인 상태와 로그아웃. */
export type SessionHandle = {
  /** 렌더할 때 저장소에서 읽은 유효한 세션. 없거나 만료면 null. */
  session: Session | null;
  /** 토큰을 지우고 로그인 화면으로 간다(안내 없음). 서버 요청은 없다. */
  logout: () => void;
};

/**
 * 로그인 상태를 렌더할 때마다 저장소에서 읽는다(Context 없이 저장소가 기준이다).
 * 화면을 열 때(라우트 이동, 새로고침)마다 저장소와 만료를 다시 확인하는 것이 spec "라우트"의 규칙이다.
 */
export function useSession(): SessionHandle {
  const navigate = useNavigate();
  // 경로가 바뀔 때마다 다시 렌더되게 location을 구독한다. 레이아웃 라우트(RequireAuth)는
  // element가 그대로라 이 구독이 없으면 자식 경로로 이동해도 세션을 다시 읽지 않는다.
  useLocation();
  // 렌더 중 Date.now는 의도다: 렌더마다 만료를 다시 판정한다. 같은 렌더 안에서 값이 어긋나도 다음 이동에서 맞춰진다.
  // oxlint-disable-next-line react/purity
  const session = sessionRepository.read(Date.now());
  const logout = useCallback(() => {
    sessionRepository.clear();
    navigate('/login', { replace: true });
  }, [navigate]);
  return { session, logout };
}
