import { useEffect, useState } from 'react';
import { Route, Routes } from 'react-router-dom';

export function HomeShell() {
  const [health, setHealth] = useState({ status: 'loading', detail: '' });

  useEffect(() => {
    let active = true;
    fetch('/health')
      .then(async (res) => {
        const body = await res.json();
        if (!active) return;
        if (res.ok) {
          setHealth({ status: 'ok', detail: `API & DB: ${body.db}` });
        } else {
          setHealth({
            status: 'error',
            detail: body?.error?.message || 'Health check failed',
          });
        }
      })
      .catch(() => {
        if (active) {
          setHealth({ status: 'error', detail: 'Server unreachable' });
        }
      });
    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="page-shell">
      <section className="card">
        <h1>Pehra</h1>
        <p className="muted">
          Shift attendance verification foundation. No business features active
          yet.
        </p>
        <p className={`status-badge status-${health.status}`}>
          {health.status === 'loading' ? 'Checking backend...' : health.detail}
        </p>
      </section>
    </main>
  );
}

export function App() {
  return (
    <Routes>
      <Route path="*" element={<HomeShell />} />
    </Routes>
  );
}
