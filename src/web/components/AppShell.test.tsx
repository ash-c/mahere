import { screen, waitFor, within } from '@testing-library/react';
import { posthog } from 'posthog-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  errorResponse,
  jsonResponse,
  renderApp,
  signedInHandlers,
  stubFetch,
  type FakeHandler,
} from '../testing/api.js';

vi.mock('posthog-js', () => ({
  posthog: {
    identify: vi.fn(),
    reset: vi.fn(),
    has_opted_out_capturing: vi.fn(() => false),
    stopSessionRecording: vi.fn(),
    startSessionRecording: vi.fn(),
  },
}));

describe('AppShell', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it.each([
    ['free', 'Free'],
    ['pro', 'Pro'],
  ] as const)('renders nav links and the %s plan badge', async (plan, label) => {
    stubFetch(signedInHandlers({ name: 'Ash', plan }));
    renderApp('/app');

    const nav = within(await screen.findByRole('navigation', { name: 'Main' }));
    expect(nav.getByRole('link', { name: 'Mahere' })).toHaveAttribute('href', '/app');
    expect(nav.getByRole('link', { name: 'Settings' })).toHaveAttribute('href', '/app/settings');
    expect(await nav.findByText(label)).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Welcome, Ash' })).toBeInTheDocument();
  });

  it('greets an account without a name', async () => {
    stubFetch(signedInHandlers({ name: '', plan: 'free' }));
    renderApp('/app');

    expect(await screen.findByText('Signed in as ash@example.com · free')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Welcome' })).toBeInTheDocument();
  });

  it('identifies the user by id and plan only, on any authed page', async () => {
    stubFetch(signedInHandlers());
    renderApp('/app/settings');

    await waitFor(() => {
      expect(posthog.identify).toHaveBeenCalledWith('user-1', { plan: 'free' });
    });
    expect(JSON.stringify(vi.mocked(posthog.identify).mock.calls)).not.toContain('ash@example.com');
  });

  it('signs out, resets PostHog, drops cached account data, and goes to /', async () => {
    const handlers = signedInHandlers();
    let signedIn = true;
    const whenSignedIn =
      (route: string, signedOut: () => Response): FakeHandler =>
      (request) =>
        signedIn ? (handlers[route]?.(request) ?? signedOut()) : signedOut();
    const { writes } = stubFetch({
      'GET /api/auth/get-session': whenSignedIn('GET /api/auth/get-session', () =>
        jsonResponse(null),
      ),
      'GET /api/app/me': whenSignedIn('GET /api/app/me', () =>
        errorResponse(401, { code: 'unauthenticated', message: 'Sign in required' }),
      ),
      'GET /api/app/status-template': () => jsonResponse({ statuses: [] }),
      'POST /api/auth/sign-out': () => {
        signedIn = false;
        return jsonResponse({ success: true });
      },
    });
    const { history, queryClient, user } = renderApp('/app/settings');
    await screen.findByText('Free');
    await waitFor(() => {
      expect(queryClient.getQueryData(['app', 'status-template'])).toEqual([]);
    });

    await user.click(screen.getByRole('button', { name: 'Sign out' }));

    await waitFor(() => {
      expect(history.location.pathname).toBe('/');
    });
    expect(writes().map((request) => request.url)).toEqual(['/api/auth/sign-out']);
    expect(posthog.reset).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('link', { name: 'Sign in' })).toBeInTheDocument();
    expect(queryClient.getQueryData(['app', 'me'])).toBeUndefined();
    expect(queryClient.getQueryData(['app', 'status-template'])).toBeUndefined();
  });
});
