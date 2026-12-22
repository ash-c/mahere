import { resolve } from 'node:path';
import { NetlifyDB } from '@netlify/database-dev';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AUTH_INTENT_HEADER } from '../../shared/auth.js';
import { apiErrorSchema } from '../../shared/errors.js';
import type { Auth } from '../auth/auth.js';
import { createDb, type AppDb } from '../db/client.js';
import type { EmailMessage, EmailSender } from '../email/sender.js';
import { DomainError } from '../errors.js';
import type { ExceptionReporter } from '../observability/posthog.js';
import { createApp } from './app.js';

const migrationsDir = resolve(process.cwd(), 'netlify/database/migrations');
const TEST_SECRET = 'test-secret-with-at-least-32-characters-654321';

const createSignedInCookie = async (db: AppDb, email: string) => {
  const messages: EmailMessage[] = [];
  const sender: EmailSender = {
    async send(msg) {
      messages.push(msg);
    },
  };
  const app = createApp({
    db,
    env: 'development',
    auth: { secret: TEST_SECRET, sender },
  });

  await app.request('http://localhost/api/auth/email-otp/send-verification-otp', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost',
      'x-nf-client-connection-ip': '203.0.113.10',
      [AUTH_INTENT_HEADER]: 'sign-up',
    },
    body: JSON.stringify({ email, type: 'sign-in' }),
  });

  const otp = /\b(\d{6})\b/.exec(messages[0]?.text ?? '')?.[1] ?? '';
  const signInRes = await app.request('http://localhost/api/auth/sign-in/email-otp', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: 'http://localhost',
      'x-nf-client-connection-ip': '203.0.113.10',
    },
    body: JSON.stringify({ email, otp, name: 'Test' }),
  });

  const cookie = signInRes.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .filter((pair): pair is string => Boolean(pair))
    .join('; ');

  return { app, cookie };
};

describe('HTTP API', () => {
  let netlifyDb: NetlifyDB;
  let db: AppDb;

  beforeAll(async () => {
    netlifyDb = new NetlifyDB({ logger: () => undefined });
    const connectionString = await netlifyDb.start();
    await netlifyDb.applyMigrations(migrationsDir);
    db = createDb(connectionString);
  });

  afterAll(async () => {
    if ('$client' in db && 'end' in db.$client && typeof db.$client.end === 'function') {
      await db.$client.end();
    }
    await netlifyDb.stop();
  });

  it('returns 200 with db ok on GET /api/health when no auth secret is configured', async () => {
    const previousSecret = process.env.BETTER_AUTH_SECRET;
    delete process.env.BETTER_AUTH_SECRET;
    try {
      const app = createApp({ db, env: 'development' });
      const res = await app.request('/api/health');

      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toContain('application/json');
      expect(await res.json()).toEqual({
        status: 'ok',
        env: 'development',
        db: 'ok',
      });

      const authRes = await app.request('/api/auth/get-session');
      expect(authRes.status).toBe(500);
      expect(await authRes.json()).toEqual({
        error: { code: 'internal_error', message: 'Internal server error' },
      });
    } finally {
      if (previousSecret !== undefined) {
        process.env.BETTER_AUTH_SECRET = previousSecret;
      }
    }
  });

  it('uses NETLIFY_DB_URL when createDb is called without arguments', async () => {
    const previousUrl = process.env.NETLIFY_DB_URL;
    const localDb = new NetlifyDB({ logger: () => undefined });
    const connectionString = await localDb.start();
    await localDb.applyMigrations(migrationsDir);
    process.env.NETLIFY_DB_URL = connectionString;

    try {
      const envDb = createDb();
      const app = createApp({ db: () => envDb });
      const res = await app.request('/api/health');
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ status: 'ok', db: 'ok' });
      if ('$client' in envDb && 'end' in envDb.$client && typeof envDb.$client.end === 'function') {
        await envDb.$client.end();
      }
    } finally {
      if (previousUrl === undefined) {
        delete process.env.NETLIFY_DB_URL;
      } else {
        process.env.NETLIFY_DB_URL = previousUrl;
      }
      await localDb.stop();
    }
  });

  it('returns 503 with db error on GET /api/health when the database throws', async () => {
    const failingDb = {
      select: () => {
        throw new Error('connection refused');
      },
    } as unknown as AppDb;

    const app = createApp({ db: failingDb, env: 'development' });
    const res = await app.request('/api/health');

    expect(res.status).toBe(503);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toEqual({
      status: 'error',
      env: 'development',
      db: 'error',
    });
  });

  it('returns 401 for unauthenticated /api/v1/* and 404 once authenticated', async () => {
    const app = createApp({
      db,
      env: 'development',
      auth: { secret: TEST_SECRET },
    });
    const unauthRes = await app.request('http://localhost/api/v1/nope');

    expect(unauthRes.status).toBe(401);
    expect(unauthRes.headers.get('content-type')).toContain('application/json');
    expect(apiErrorSchema.parse(await unauthRes.json())).toEqual({
      error: { code: 'unauthenticated', message: 'Authentication required' },
    });

    const { app: authedApp, cookie } = await createSignedInCookie(db, 'v1-routes@example.com');
    const authedRes = await authedApp.request('http://localhost/api/v1/nope', {
      headers: { cookie },
    });

    expect(authedRes.status).toBe(404);
    expect(authedRes.headers.get('content-type')).toContain('application/json');
    expect(apiErrorSchema.parse(await authedRes.json())).toEqual({
      error: { code: 'not_found', message: 'Not found' },
    });
  });

  it('rejects POST to /api/v1/* with a foreign or missing Origin with 403 csrf_failed', async () => {
    const app = createApp({
      db,
      env: 'development',
      auth: { secret: TEST_SECRET },
    });

    const foreignRes = await app.request('http://localhost/api/v1/nope', {
      method: 'POST',
      headers: { origin: 'https://evil.example.com' },
    });
    expect(foreignRes.status).toBe(403);
    expect(apiErrorSchema.parse(await foreignRes.json())).toEqual({
      error: { code: 'csrf_failed', message: 'Cross-origin request rejected' },
    });

    const missingRes = await app.request('http://localhost/api/v1/nope', {
      method: 'POST',
    });
    expect(missingRes.status).toBe(403);
    expect(apiErrorSchema.parse(await missingRes.json())).toEqual({
      error: { code: 'csrf_failed', message: 'Cross-origin request rejected' },
    });
  });

  it('returns 401 on GET /api/app/me without a session cookie', async () => {
    const app = createApp({
      db,
      env: 'development',
      auth: { secret: TEST_SECRET },
    });
    const res = await app.request('http://localhost/api/app/me');

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({
      error: { code: 'unauthenticated', message: 'Authentication required' },
    });
  });

  it('rejects POST to /api/app/* with a foreign or missing Origin with 403 csrf_failed', async () => {
    const app = createApp({
      db,
      env: 'development',
      auth: { secret: TEST_SECRET },
    });

    const foreignRes = await app.request('http://localhost/api/app/nope', {
      method: 'POST',
      headers: { origin: 'https://evil.example.com' },
    });
    expect(foreignRes.status).toBe(403);
    expect(await foreignRes.json()).toEqual({
      error: { code: 'csrf_failed', message: 'Cross-origin request rejected' },
    });

    const missingRes = await app.request('http://localhost/api/app/nope', {
      method: 'POST',
    });
    expect(missingRes.status).toBe(403);
    expect(await missingRes.json()).toEqual({
      error: { code: 'csrf_failed', message: 'Cross-origin request rejected' },
    });

    const invalidUrlRes = await app.request('http://localhost/api/app/nope', {
      method: 'POST',
      headers: { origin: 'not-a-url' },
    });
    expect(invalidUrlRes.status).toBe(403);
  });

  it('allows POST with an allowed Netlify Origin and returns JSON 404 for unknown authenticated /api/app/* routes', async () => {
    const { app, cookie } = await createSignedInCookie(db, 'app-routes@example.com');

    const getNotFound = await app.request('http://localhost/api/app/nope', {
      headers: { cookie },
    });
    expect(getNotFound.status).toBe(404);
    expect(await getNotFound.json()).toEqual({
      error: { code: 'not_found', message: 'Not found' },
    });

    const postSameOrigin = await app.request('http://localhost/api/app/nope', {
      method: 'POST',
      headers: {
        cookie,
        origin: 'http://localhost',
      },
    });
    expect(postSameOrigin.status).toBe(404);

    const postAllowedPreview = await app.request('http://localhost/api/app/nope', {
      method: 'POST',
      headers: {
        cookie,
        origin: 'https://deploy-preview-9--mahere-dev.netlify.app',
      },
    });
    expect(postAllowedPreview.status).toBe(404);

    const postHttpProd = await app.request('http://localhost/api/app/nope', {
      method: 'POST',
      headers: {
        cookie,
        origin: 'http://mahere-prod.netlify.app',
      },
    });
    expect(postHttpProd.status).toBe(403);
  });

  it('returns JSON 404 for unknown /api/* routes', async () => {
    const app = createApp({ db, env: 'development' });
    const res = await app.request('/api/unknown');

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: { code: 'not_found', message: 'Not found' },
    });
  });

  it('maps DomainError and unexpected errors in onError', async () => {
    const app = createApp({ db, env: 'development' });
    app.get('/domain-err', () => {
      throw new DomainError('signups_closed', 'Sign-ups are currently closed.', 403);
    });
    app.get('/boom', () => {
      throw new Error('unexpected failure');
    });

    const domainRes = await app.request('/api/domain-err');
    expect(domainRes.status).toBe(403);
    expect(await domainRes.json()).toEqual({
      error: { code: 'signups_closed', message: 'Sign-ups are currently closed.' },
    });

    const res = await app.request('/api/boom');
    expect(res.status).toBe(500);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toEqual({
      error: { code: 'internal_error', message: 'Internal server error' },
    });
  });

  it('reports unexpected errors to the observability reporter, awaits flush before returning 500, and skips DomainError and /health 503', async () => {
    let flushResolved = false;
    const captureException = vi.fn();
    const flush = vi.fn(async () => {
      await Promise.resolve();
      flushResolved = true;
    });
    const reporter: ExceptionReporter = { captureException, flush };

    const failingDb = {
      select: () => {
        throw new Error('db down');
      },
    } as unknown as AppDb;

    const app = createApp({
      db: failingDb,
      env: 'development',
      observability: () => reporter,
    });
    app.get('/domain-err', () => {
      throw new DomainError('signups_closed', 'Sign-ups are currently closed.', 403);
    });
    app.get('/plan-err', () => {
      throw new DomainError('plan_required', 'Upgrade to Pro.', 403, {
        entitlement: 'customStatuses',
      });
    });
    app.get('/boom', () => {
      throw new Error('unexpected boom');
    });

    const healthRes = await app.request('/api/health');
    expect(healthRes.status).toBe(503);
    expect(captureException).not.toHaveBeenCalled();

    const domainRes = await app.request('/api/domain-err');
    expect(domainRes.status).toBe(403);
    expect(captureException).not.toHaveBeenCalled();

    const planRes = await app.request('/api/plan-err');
    expect(planRes.status).toBe(403);
    expect(apiErrorSchema.parse(await planRes.json())).toEqual({
      error: {
        code: 'plan_required',
        message: 'Upgrade to Pro.',
        entitlement: 'customStatuses',
      },
    });
    expect(captureException).not.toHaveBeenCalled();

    const boomRes = await app.request('/api/boom', {
      headers: { 'x-nf-request-id': 'nf-req-123' },
    });
    expect(boomRes.status).toBe(500);
    expect(flushResolved).toBe(true);
    expect(captureException).toHaveBeenCalledTimes(1);
    expect(captureException).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'unexpected boom' }),
      {
        distinctId: 'anonymous',
        properties: {
          route: '/api/boom',
          method: 'GET',
          requestId: 'nf-req-123',
          env: 'development',
        },
      },
    );
    expect(flush).toHaveBeenCalledTimes(1);
  });

  it('uses the authenticated user id as distinctId when an /api/app route throws after requireSession', async () => {
    const captureException = vi.fn();
    const flush = vi.fn().mockResolvedValue(undefined);
    const reporter: ExceptionReporter = { captureException, flush };

    const failingDb = {
      insert: () => {
        throw new Error('db failure after auth');
      },
      select: () => {
        throw new Error('db failure after auth');
      },
    } as unknown as AppDb;

    const fakeAuth = {
      api: {
        getSession: vi.fn().mockResolvedValue({
          user: { id: 'user-42', email: 'ash@example.com', name: 'Ash' },
          session: { id: 'sess-42', userId: 'user-42', expiresAt: new Date(Date.now() + 60_000) },
        }),
      },
      handler: vi.fn(),
    } as unknown as Auth;

    const app = createApp({
      db: failingDb,
      env: 'development',
      auth: () => fakeAuth,
      observability: () => reporter,
    });

    const res = await app.request('http://localhost/api/app/me');
    expect(res.status).toBe(500);
    expect(captureException).toHaveBeenCalledTimes(1);
    expect(captureException).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'db failure after auth' }),
      {
        distinctId: 'user-42',
        properties: {
          route: '/api/app/me',
          method: 'GET',
          env: 'development',
        },
      },
    );
    expect(flush).toHaveBeenCalledTimes(1);
  });
});
