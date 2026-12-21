import type { ReactElement } from 'react';
import {
  BrowserRouter,
  Navigate,
  Outlet,
  Route,
  Routes,
  useLocation,
} from 'react-router';
import { ErrorBoundary } from './components/ErrorBoundary';
import { useSession } from './hooks/useSession';
import { ConsoleLayoutPage } from './pages/ConsoleLayoutPage';
import { LoginPage } from './pages/LoginPage';
import { SignupPage } from './pages/SignupPage';
import { WorkspaceListPage } from './pages/WorkspaceListPage';
import type { LoginLocationState } from './types/auth';

/**
 * 로그인한 유저만 들어오는 라우트. 아니면 원래 경로를 넘겨 로그인 화면으로 보낸다(안내 없음).
 * 다음 화면들도 이 아래의 `ConsoleLayoutPage`(공통 머리글) 안에 둔다.
 */
function RequireAuth(): ReactElement {
  const { session } = useSession();
  const location = useLocation();
  if (session === null) {
    const state: LoginLocationState = {
      from: location.pathname + location.search,
    };
    return <Navigate to="/login" replace state={state} />;
  }
  return <Outlet />;
}

/** 로그인 안 한 유저만 들어오는 라우트(가입·로그인). 로그인 상태면 첫 화면으로 보낸다. */
function RequireGuest(): ReactElement {
  const { session } = useSession();
  if (session !== null) return <Navigate to="/" replace />;
  return <Outlet />;
}

/** 앱 루트: 최상위 ErrorBoundary 아래에 라우트를 둔다. 화면·Provider는 여기에 등록한다. */
export function App(): ReactElement {
  return (
    <ErrorBoundary>
      <BrowserRouter>
        <Routes>
          <Route element={<RequireAuth />}>
            <Route element={<ConsoleLayoutPage />}>
              <Route path="/" element={<WorkspaceListPage />} />
            </Route>
          </Route>
          <Route element={<RequireGuest />}>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/signup" element={<SignupPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
