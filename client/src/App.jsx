import { useCallback, useEffect, useState } from 'react';
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { apiRequest, setCsrfToken } from './api.js';
import { LoginPage } from './pages/LoginPage.jsx';
import { SitesPage } from './pages/SitesPage.jsx';
import { GuardsPage } from './pages/GuardsPage.jsx';
import { SupervisorTodayPage } from './pages/SupervisorTodayPage.jsx';

export function AppShell({ user, onLogout }) {
  const location = useLocation();
  const isOwner = user.role === 'OWNER';

  return (
    <div className="app-frame">
      <header className="top-nav">
        <div className="top-nav-brand">
          <strong>Pehra</strong>
          <span className="badge badge-muted">
            {user.role} • {user.name}
          </span>
        </div>
        <nav className="top-nav-links">
          <Link
            to="/today"
            className={location.pathname === '/today' ? 'nav-active' : ''}
          >
            Today
          </Link>
          <Link
            to="/sites"
            className={location.pathname === '/sites' ? 'nav-active' : ''}
          >
            {isOwner ? 'Sites' : 'Assigned Sites'}
          </Link>
          {isOwner && (
            <Link
              to="/guards"
              className={location.pathname === '/guards' ? 'nav-active' : ''}
            >
              Guards
            </Link>
          )}
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onLogout}
          >
            Sign Out
          </button>
        </nav>
      </header>

      <main className="page-shell">
        <Routes>
          <Route path="/today" element={<SupervisorTodayPage />} />
          <Route path="/sites" element={<SitesPage user={user} />} />
          <Route path="/guards" element={<GuardsPage user={user} />} />
          <Route
            path="*"
            element={<Navigate to={isOwner ? '/sites' : '/today'} replace />}
          />
        </Routes>
      </main>
    </div>
  );
}

export function App() {
  const [authState, setAuthState] = useState({
    loading: true,
    user: null,
    error: '',
  });

  const fetchSession = useCallback(async () => {
    try {
      const data = await apiRequest('/api/auth/me');
      setCsrfToken(data.csrfToken);
      return { loading: false, user: data.user, error: '' };
    } catch (err) {
      if (err.status === 401) {
        setCsrfToken('');
        return { loading: false, user: null, error: '' };
      }
      return {
        loading: false,
        user: null,
        error: err.message || 'Unable to reach server',
      };
    }
  }, []);

  const loadSession = useCallback(async () => {
    setAuthState((prev) => ({ ...prev, loading: true, error: '' }));
    const nextState = await fetchSession();
    setAuthState(nextState);
  }, [fetchSession]);

  useEffect(() => {
    let active = true;
    fetchSession().then((nextState) => {
      if (active) setAuthState(nextState);
    });
    return () => {
      active = false;
    };
  }, [fetchSession]);

  async function handleLogin(email, password) {
    const data = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    setCsrfToken(data.csrfToken);
    setAuthState({ loading: false, user: data.user, error: '' });
  }

  async function handleLogout() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } finally {
      setCsrfToken('');
      setAuthState({ loading: false, user: null, error: '' });
    }
  }

  if (authState.loading) {
    return (
      <main className="page-shell">
        <section className="card">
          <h1>Pehra</h1>
          <p className="muted">Checking session...</p>
        </section>
      </main>
    );
  }

  if (authState.error) {
    return (
      <main className="page-shell">
        <section className="card">
          <h1>Pehra</h1>
          <div className="alert alert-error" role="alert">
            <p>{authState.error}</p>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={loadSession}
            >
              Retry
            </button>
          </div>
        </section>
      </main>
    );
  }

  if (!authState.user) {
    return <LoginPage onLoginSuccess={handleLogin} />;
  }

  return <AppShell user={authState.user} onLogout={handleLogout} />;
}
