import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { App } from '../src/App.jsx';

describe('Client smoke test', () => {
  it('renders the Pehra foundation shell', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <App />
      </MemoryRouter>
    );
    expect(html).toContain('Pehra');
    expect(html).toContain('Checking backend...');
  });
});
