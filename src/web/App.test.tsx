import { QueryClient } from '@tanstack/react-query';
import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.js';

const createTestQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });

describe('App', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders Mahere and live healthy API status on the index route', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ status: 'ok', env: 'development', db: 'ok' }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );

    const history = createMemoryHistory({ initialEntries: ['/'] });
    render(<App history={history} queryClient={createTestQueryClient()} />);

    expect(await screen.findByRole('heading', { name: 'Mahere' })).toBeInTheDocument();
    expect(await screen.findByText('Healthy')).toBeInTheDocument();
    expect(screen.getByText('Environment: development | Database: ok')).toBeInTheDocument();
  });

  it('renders unhealthy API status when /api/health returns 503', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ status: 'error', env: 'development', db: 'error' }), {
          status: 503,
          headers: { 'content-type': 'application/json' },
        }),
      ),
    );

    const history = createMemoryHistory({ initialEntries: ['/'] });
    render(<App history={history} queryClient={createTestQueryClient()} />);

    expect(await screen.findByText('Unhealthy')).toBeInTheDocument();
    expect(screen.getByText('API health check failed.')).toBeInTheDocument();
  });

  it('renders the not-found route for unknown deep links', async () => {
    const history = createMemoryHistory({ initialEntries: ['/some/deep/link'] });
    render(<App history={history} />);

    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to home' })).toHaveAttribute('href', '/');
  });
});
