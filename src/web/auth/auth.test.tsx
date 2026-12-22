import { QueryClient } from '@tanstack/react-query';
import { createMemoryHistory } from '@tanstack/react-router';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { posthog } from 'posthog-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AUTH_INTENT_HEADER, FIRST_NAME_MAX_LENGTH } from '../../shared/auth.js';
import { App } from '../App.js';
import { formatAuthError, getSafeRedirect } from './errors.js';

vi.mock('posthog-js', () => ({
  posthog: {
    init: vi.fn(),
    identify: vi.fn(),
    reset: vi.fn(),
    captureException: vi.fn(),
    opt_out_capturing: vi.fn(),
    opt_in_capturing: vi.fn(),
    has_opted_out_capturing: vi.fn(() => false),
    stopSessionRecording: vi.fn(),
    startSessionRecording: vi.fn(),
  },
}));

const createTestQueryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

const mockSessionPayload = {
  session: {
    id: 'sess-1',
    userId: 'user-1',
    token: 'tok-1',
    expiresAt: '2027-01-01T00:00:00.000Z',
    createdAt: '2026-12-13T00:00:00.000Z',
    updatedAt: '2026-12-13T00:00:00.000Z',
  },
  user: {
    id: 'user-1',
    email: 'ash@example.com',
    name: 'Ash',
    emailVerified: true,
    createdAt: '2026-12-13T00:00:00.000Z',
    updatedAt: '2026-12-13T00:00:00.000Z',
  },
};

const getUrl = (input: RequestInfo | URL): string => {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  return input.url;
};

const getHeader = (init: RequestInit | undefined, name: string): string | null =>
  new Headers(init?.headers).get(name);

describe('Auth web flows', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('formats auth errors including first_name_required and sanitizes redirect paths', () => {
    expect(formatAuthError({ code: 'first_name_required' })).toBe(
      'Please enter your first name to create an account.',
    );
    expect(formatAuthError({ status: 429 })).toMatch(/too many requests/i);
    expect(formatAuthError({ code: 'signups_closed' })).toMatch(/sign-ups are currently closed/i);
    expect(formatAuthError({ code: 'TOO_MANY_ATTEMPTS' })).toMatch(/too many invalid attempts/i);
    expect(formatAuthError({ code: 'OTP_EXPIRED' })).toMatch(/invalid or expired/i);
    expect(formatAuthError({ message: 'Custom error' })).toBe('Custom error');
    expect(formatAuthError({})).toBe('Something went wrong. Please try again.');

    expect(getSafeRedirect('/app')).toBe('/app');
    expect(getSafeRedirect('//evil.example.com')).toBe('/app');
    expect(getSafeRedirect('https://evil.example.com')).toBe('/app');
    expect(getSafeRedirect(undefined)).toBe('/app');
  });

  it('redirects /app to /sign-in?redirect=/app when unauthenticated', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = getUrl(input);
        if (url.includes('/api/auth/get-session')) {
          return Promise.resolve(jsonResponse(null, 200));
        }
        return Promise.resolve(jsonResponse({ error: 'unexpected' }, 404));
      }),
    );

    const history = createMemoryHistory({ initialEntries: ['/app'] });
    render(<App history={history} queryClient={createTestQueryClient()} />);

    expect(await screen.findByRole('heading', { name: 'Sign in to Mahere' })).toBeInTheDocument();
    expect(history.location.pathname).toBe('/sign-in');
    expect(history.location.search).toBe('?redirect=%2Fapp');
  });

  it('redirects from _authed to /sign-in when useSession resolves to null after beforeLoad', async () => {
    let getSessionCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = getUrl(input);
        if (url.includes('/api/auth/get-session')) {
          getSessionCalls += 1;
          return Promise.resolve(jsonResponse(getSessionCalls === 1 ? mockSessionPayload : null));
        }
        if (url.includes('/api/app/me')) {
          return Promise.resolve(jsonResponse({ error: { code: 'unauthenticated' } }, 401));
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const history = createMemoryHistory({ initialEntries: ['/app'] });
    render(<App history={history} queryClient={createTestQueryClient()} />);

    expect(await screen.findByRole('heading', { name: 'Sign in to Mahere' })).toBeInTheDocument();
    expect(history.location.pathname).toBe('/sign-in');
    expect(history.location.search).toBe('?redirect=%2Fapp');
  });

  it('completes the two-step sign-in flow with sign-in intent, generic copy, sign-up link, and sign-out to /', async () => {
    let signedIn = false;
    let capturedIntent: string | null = null;
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = getUrl(input);
        if (url.includes('/api/auth/email-otp/send-verification-otp')) {
          capturedIntent = getHeader(init, AUTH_INTENT_HEADER);
          return Promise.resolve(jsonResponse({ success: true }, 200));
        }
        if (url.includes('/api/auth/sign-in/email-otp')) {
          signedIn = true;
          return Promise.resolve(
            jsonResponse({ token: 'tok-1', user: mockSessionPayload.user }, 200),
          );
        }
        if (url.includes('/api/auth/get-session')) {
          return Promise.resolve(jsonResponse(signedIn ? mockSessionPayload : null, 200));
        }
        if (url.includes('/api/app/me')) {
          return Promise.resolve(
            jsonResponse(
              {
                user: { id: 'user-1', email: 'ash@example.com', name: 'Ash' },
                plan: 'free',
              },
              200,
            ),
          );
        }
        if (url.includes('/api/auth/sign-out')) {
          signedIn = false;
          return Promise.resolve(jsonResponse({ success: true }, 200));
        }
        if (url.includes('/api/health')) {
          return Promise.resolve(jsonResponse({ status: 'ok', env: 'development', db: 'ok' }, 200));
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const user = userEvent.setup();
    const history = createMemoryHistory({ initialEntries: ['/sign-in?redirect=/app'] });
    render(<App history={history} queryClient={createTestQueryClient()} />);

    const signUpLink = await screen.findByRole('link', { name: /create an account/i });
    expect(signUpLink).toHaveAttribute('href', '/sign-up?redirect=%2Fapp');

    const emailInput = screen.getByLabelText(/email address/i);
    await user.type(emailInput, 'ash@example.com');
    await user.click(screen.getByRole('button', { name: /send sign-in code/i }));

    expect(capturedIntent).toBe('sign-in');
    expect(
      await screen.findByText(
        "If an account exists for ash@example.com, we've sent a 6-digit code.",
      ),
    ).toBeInTheDocument();

    const codeInput = screen.getByLabelText(/one-time code/i);
    expect(codeInput).toHaveAttribute('autocomplete', 'one-time-code');
    expect(codeInput).toHaveAttribute('inputmode', 'numeric');

    await user.type(codeInput, '123456');
    await user.click(screen.getByRole('button', { name: /verify and sign in/i }));

    expect(await screen.findByText('Signed in as ash@example.com · free')).toBeInTheDocument();

    expect(posthog.stopSessionRecording).toHaveBeenCalled();
    expect(posthog.startSessionRecording).toHaveBeenCalled();
    expect(posthog.identify).toHaveBeenCalledWith('user-1', { plan: 'free' });
    expect(JSON.stringify(vi.mocked(posthog.identify).mock.calls)).not.toContain('ash@example.com');

    const analyticsSwitch = screen.getByRole('checkbox', {
      name: /share anonymous error reports and usage analytics/i,
    });
    expect(analyticsSwitch).toBeChecked();

    await user.click(analyticsSwitch);
    expect(analyticsSwitch).not.toBeChecked();
    expect(posthog.opt_out_capturing).toHaveBeenCalledTimes(1);

    await user.click(analyticsSwitch);
    expect(analyticsSwitch).toBeChecked();
    expect(posthog.opt_in_capturing).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /sign out/i }));

    await waitFor(() => {
      expect(history.location.pathname).toBe('/');
    });
    expect(posthog.reset).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/sign-in',
    );
    expect(screen.getByRole('link', { name: 'Sign up' })).toHaveAttribute('href', '/sign-up');
  });

  it('completes the /sign-up flow with first name, sign-up intent header, and sign-in link', async () => {
    let signedIn = false;
    let capturedIntent: string | null = null;
    let capturedVerifyBody: Record<string, unknown> | null = null;
    let sendCount = 0;
    let verifyCount = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = getUrl(input);
        if (url.includes('/api/auth/email-otp/send-verification-otp')) {
          capturedIntent = getHeader(init, AUTH_INTENT_HEADER);
          sendCount += 1;
          if (sendCount === 1) {
            return Promise.resolve(
              jsonResponse({ code: 'TOO_MANY_REQUESTS', message: 'Rate limited' }, 429),
            );
          }
          return Promise.resolve(jsonResponse({ success: true }, 200));
        }
        if (url.includes('/api/auth/sign-in/email-otp')) {
          capturedVerifyBody = JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>;
          verifyCount += 1;
          if (verifyCount === 1) {
            return Promise.resolve(
              jsonResponse({ code: 'first_name_required', message: 'Missing name' }, 400),
            );
          }
          signedIn = true;
          return Promise.resolve(
            jsonResponse({ token: 'tok-1', user: mockSessionPayload.user }, 200),
          );
        }
        if (url.includes('/api/auth/get-session')) {
          return Promise.resolve(jsonResponse(signedIn ? mockSessionPayload : null, 200));
        }
        if (url.includes('/api/app/me')) {
          return Promise.resolve(
            jsonResponse(
              {
                user: { id: 'user-1', email: 'ash@example.com', name: 'Ash' },
                plan: 'free',
              },
              200,
            ),
          );
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const user = userEvent.setup();
    const history = createMemoryHistory({ initialEntries: ['/sign-up?redirect=/app'] });
    render(<App history={history} queryClient={createTestQueryClient()} />);

    const signInLink = await screen.findByRole('link', { name: /^sign in$/i });
    expect(signInLink).toHaveAttribute('href', '/sign-in?redirect=%2Fapp');

    const firstNameInput = screen.getByLabelText(/first name/i);
    expect(firstNameInput).toHaveAttribute('autocomplete', 'given-name');
    expect(firstNameInput).toHaveAttribute('maxlength', String(FIRST_NAME_MAX_LENGTH));

    const emailInput = screen.getByLabelText(/email address/i);
    await user.type(firstNameInput, '  Ash  ');
    await user.type(emailInput, 'ash@example.com');

    // First send returns 429
    await user.click(screen.getByRole('button', { name: /send sign-up code/i }));
    expect(capturedIntent).toBe('sign-up');
    expect(await screen.findByRole('alert')).toHaveTextContent(/too many requests/i);

    // Second send succeeds
    await user.click(screen.getByRole('button', { name: /send sign-up code/i }));
    await screen.findByLabelText(/one-time code/i);

    // Change details goes back to step 1 and preserves inputs
    await user.click(screen.getByRole('button', { name: /change details/i }));
    expect(await screen.findByLabelText(/first name/i)).toHaveValue('  Ash  ');

    // Send again and verify
    await user.click(screen.getByRole('button', { name: /send sign-up code/i }));
    const codeInputAgain = await screen.findByLabelText(/one-time code/i);
    await user.type(codeInputAgain, '123456');

    // First verify returns first_name_required
    await user.click(screen.getByRole('button', { name: /verify and create account/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /please enter your first name to create an account/i,
    );

    // Second verify succeeds and sends trimmed name
    await user.click(screen.getByRole('button', { name: /verify and create account/i }));
    expect(capturedVerifyBody).toEqual({
      email: 'ash@example.com',
      otp: '123456',
      name: 'Ash',
    });
    expect(await screen.findByText('Signed in as ash@example.com · free')).toBeInTheDocument();
  });

  it('displays readable errors for signups_closed, invalid code, TOO_MANY_ATTEMPTS, and 429', async () => {
    let sendCount = 0;
    let verifyCount = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = getUrl(input);
        if (url.includes('/api/auth/email-otp/send-verification-otp')) {
          sendCount += 1;
          if (sendCount === 1) {
            return Promise.resolve(
              jsonResponse({ code: 'TOO_MANY_REQUESTS', message: 'Rate limited' }, 429),
            );
          }
          return Promise.resolve(jsonResponse({ success: true }, 200));
        }
        if (url.includes('/api/auth/sign-in/email-otp')) {
          verifyCount += 1;
          if (verifyCount === 1) {
            return Promise.resolve(jsonResponse({ code: 'INVALID_OTP', message: 'Invalid' }, 400));
          }
          if (verifyCount === 2) {
            return Promise.resolve(
              jsonResponse({ code: 'TOO_MANY_ATTEMPTS', message: 'Too many attempts' }, 403),
            );
          }
          return Promise.resolve(jsonResponse({ code: 'signups_closed', message: 'Closed' }, 403));
        }
        return Promise.resolve(jsonResponse(null, 200));
      }),
    );

    const user = userEvent.setup();
    const history = createMemoryHistory({ initialEntries: ['/sign-in'] });
    render(<App history={history} queryClient={createTestQueryClient()} />);

    const emailInput = await screen.findByLabelText(/email address/i);
    await user.type(emailInput, 'user@example.com');

    // 429 on send
    await user.click(screen.getByRole('button', { name: /send sign-in code/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/too many requests/i);

    // Succeed on second send
    await user.click(screen.getByRole('button', { name: /send sign-in code/i }));
    const codeInput = await screen.findByLabelText(/one-time code/i);

    // INVALID_OTP
    await user.type(codeInput, '000000');
    await user.click(screen.getByRole('button', { name: /verify and sign in/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/invalid or expired/i);

    // TOO_MANY_ATTEMPTS
    await user.click(screen.getByRole('button', { name: /verify and sign in/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/too many invalid attempts/i);

    // signups_closed
    await user.click(screen.getByRole('button', { name: /verify and sign in/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/sign-ups are currently closed/i);

    // Change email returns to step 1
    await user.click(screen.getByRole('button', { name: /change email/i }));
    expect(await screen.findByLabelText(/email address/i)).toBeInTheDocument();
  });

  it('shows Open app on / when authenticated and error state on /app when /api/app/me fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = getUrl(input);
        if (url.includes('/api/auth/get-session')) {
          return Promise.resolve(jsonResponse(mockSessionPayload, 200));
        }
        if (url.includes('/api/health')) {
          return Promise.resolve(jsonResponse({ status: 'ok', env: 'development', db: 'ok' }, 200));
        }
        if (url.includes('/api/app/me')) {
          return Promise.resolve(jsonResponse({ error: { code: 'internal_error' } }, 500));
        }
        return Promise.resolve(jsonResponse({}, 404));
      }),
    );

    const history = createMemoryHistory({ initialEntries: ['/'] });
    render(<App history={history} queryClient={createTestQueryClient()} />);

    const openAppLink = await screen.findByRole('link', { name: 'Open app' });
    expect(openAppLink).toHaveAttribute('href', '/app');

    const user = userEvent.setup();
    await user.click(openAppLink);

    expect(await screen.findByText('Unable to load account details.')).toBeInTheDocument();
  });
});
