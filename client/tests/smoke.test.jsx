import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { App } from '../src/App.jsx';
import { LoginPage } from '../src/pages/LoginPage.jsx';
import { SupervisorTodayPage } from '../src/pages/SupervisorTodayPage.jsx';

describe('Client Phase 2 & 3 views', () => {
  it('renders session check shell on initial load', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <App />
      </MemoryRouter>
    );
    expect(html).toContain('Pehra');
    expect(html).toContain('Checking session...');
  });

  it('renders sign-in form fields clearly', () => {
    const html = renderToStaticMarkup(
      <LoginPage onLoginSuccess={async () => {}} />
    );
    expect(html).toContain('Pehra Sign In');
    expect(html).toContain('type="email"');
    expect(html).toContain('type="password"');
  });

  it('renders supervisor today loading state with safe -- counts (never 0 At-Risk)', () => {
    const html = renderToStaticMarkup(<SupervisorTodayPage />);
    expect(html).toContain('At-Risk');
    expect(html).toContain('--');
    expect(html).not.toContain('Find replacement');
  });
});
