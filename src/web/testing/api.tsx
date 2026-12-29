import { QueryClient } from '@tanstack/react-query';
import { createMemoryHistory } from '@tanstack/react-router';
import { render } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import type { Project } from '../../shared/projects.js';
import type { Status } from '../../shared/statuses.js';
import { App } from '../App.js';

export interface RecordedRequest {
  method: string;
  url: string;
  body?: unknown;
}

export type FakeHandler = (request: RecordedRequest) => Response;

export const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

export const errorResponse = (status: number, error: Record<string, unknown>) =>
  jsonResponse({ error }, status);

export const createTestQueryClient = () =>
  new QueryClient({ defaultOptions: { queries: { retry: false } } });

/** Stubs `fetch` with handlers keyed by `METHOD /path` and records every request. */
export const stubFetch = (handlers: Record<string, FakeHandler>) => {
  const requests: RecordedRequest[] = [];
  const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname, search } = new URL(
      input instanceof Request ? input.url : input,
      'http://localhost',
    );
    const request: RecordedRequest = {
      method: init?.method ?? 'GET',
      url: `${pathname}${search}`,
      ...(typeof init?.body === 'string' && { body: JSON.parse(init.body) as unknown }),
    };
    requests.push(request);
    const handler = handlers[`${request.method} ${pathname}`];
    return Promise.resolve(
      handler?.(request) ?? errorResponse(404, { code: 'not_found', message: 'Not found' }),
    );
  });
  vi.stubGlobal('fetch', fetchMock);
  const writes = () => requests.filter((request) => request.method !== 'GET');
  return { fetchMock, requests, writes };
};

export const createStatus = (overrides: Partial<Status> & Pick<Status, 'key'>): Status => ({
  id: `id-${overrides.key}`,
  name: overrides.key,
  category: 'unstarted',
  position: 0,
  ...overrides,
});

const DATE = '2026-12-13T00:00:00.000Z';

export const createProject = (
  overrides: Partial<Project> & Pick<Project, 'key' | 'name'>,
): Project => ({
  id: `proj-${overrides.key.toLowerCase()}`,
  description: '',
  archivedAt: null,
  lockedAt: null,
  statusesCustomizedAt: null,
  createdAt: DATE,
  updatedAt: DATE,
  ...overrides,
});

export const signedInHandlers = (
  account: { name: string; plan: 'free' | 'pro' } = { name: 'Ash', plan: 'free' },
): Record<string, FakeHandler> => ({
  'GET /api/auth/get-session': () =>
    jsonResponse({
      session: {
        id: 'sess-1',
        userId: 'user-1',
        token: 'tok-1',
        expiresAt: '2099-01-01T00:00:00.000Z',
        createdAt: DATE,
        updatedAt: DATE,
      },
      user: {
        id: 'user-1',
        email: 'ash@example.com',
        name: account.name,
        emailVerified: true,
        createdAt: DATE,
        updatedAt: DATE,
      },
    }),
  'GET /api/app/me': () =>
    jsonResponse({
      user: { id: 'user-1', email: 'ash@example.com', name: account.name },
      plan: account.plan,
    }),
});

export const renderApp = (path: string) => {
  const history = createMemoryHistory({ initialEntries: [path] });
  const queryClient = createTestQueryClient();
  render(<App history={history} queryClient={queryClient} />);
  return { history, queryClient, user: userEvent.setup() };
};
