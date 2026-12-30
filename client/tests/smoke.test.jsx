import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { App } from '../src/App.jsx';
import { LoginPage } from '../src/pages/LoginPage.jsx';

describe('Client Phase 2 views', () => {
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
});
