import { resolve } from 'node:path';
import { NetlifyDB } from '@netlify/database-dev';
import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type AppDb } from '../db/client.js';
import { appMeta, billingAccounts, rateLimit, statuses, user } from '../db/schema.js';
import type { EmailMessage, EmailSender } from '../email/sender.js';
import { createApp } from '../http/app.js';
import { createAuth } from './auth.js';

const migrationsDir = resolve(process.cwd(), 'netlify/database/migrations');
const TEST_SECRET = 'test-secret-with-at-least-32-characters-123456';

const createCapturingSender = () => {
  const messages: EmailMessage[] = [];
  const sender: EmailSender = {
    async send(msg) {
      messages.push(msg);
    },
  };
  const extractCode = (index = messages.length - 1): string => {
    const msg = messages[index];
    if (!msg) {
      throw new Error('No email captured');
    }
    const match = /\b(\d{6})\b/.exec(msg.text);
    if (!match?.[1]) {
      throw new Error(`No 6-digit OTP found in: ${msg.text}`);
    }
    return match[1];
  };
  return { sender, messages, extractCode };
};

const extractCookieHeader = (res: Response): string => {
  const setCookies = res.headers.getSetCookie();
  return setCookies
    .map((cookie) => cookie.split(';')[0])
    .filter((pair): pair is string => Boolean(pair))
    .join('; ');
};

describe('Better Auth email OTP flow', () => {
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

  beforeEach(async () => {
    await db.delete(rateLimit);
    await db.delete(appMeta).where(eq(appMeta.key, 'signups'));
  });

  it('completes OTP sign-in, sets session cookie, seeds defaults, and serves /api/app/me', async () => {
    const { sender, messages, extractCode } = createCapturingSender();
    const app = createApp({
      db,
      env: 'development',
      auth: { secret: TEST_SECRET, sender },
    });

    const email = 'solo@example.com';
    const sendRes = await app.request('http://localhost/api/auth/email-otp/send-verification-otp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://localhost',
        'x-nf-client-connection-ip': '198.51.100.1',
      },
      body: JSON.stringify({ email, type: 'sign-in' }),
    });

    expect(sendRes.status).toBe(200);
    expect(messages).toHaveLength(1);
    const otp = extractCode();

    const signInRes = await app.request('http://localhost/api/auth/sign-in/email-otp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://localhost',
        'x-nf-client-connection-ip': '198.51.100.1',
      },
      body: JSON.stringify({ email, otp }),
    });

    expect(signInRes.status).toBe(200);
    const cookie = extractCookieHeader(signInRes);
    expect(cookie).toContain('mahere.session_token=');

    const meRes = await app.request('http://localhost/api/app/me', {
      headers: { cookie },
    });
    expect(meRes.status).toBe(200);
    const meBody = (await meRes.json()) as {
      user: { id: string; email: string; name: string };
      plan: string;
    };
    expect(meBody.user.email).toBe(email);
    expect(meBody.plan).toBe('free');

    const seededStatuses = await db
      .select({
        key: statuses.key,
        category: statuses.category,
        position: statuses.position,
        projectId: statuses.projectId,
      })
      .from(statuses)
      .where(eq(statuses.userId, meBody.user.id))
      .orderBy(asc(statuses.position));

    expect(seededStatuses).toEqual([
      { key: 'backlog', category: 'backlog', position: 0, projectId: null },
      { key: 'todo', category: 'unstarted', position: 1, projectId: null },
      { key: 'in_progress', category: 'started', position: 2, projectId: null },
      { key: 'done', category: 'done', position: 3, projectId: null },
      { key: 'cancelled', category: 'cancelled', position: 4, projectId: null },
    ]);

    const billingRows = await db
      .select()
      .from(billingAccounts)
      .where(eq(billingAccounts.userId, meBody.user.id));
    expect(billingRows).toHaveLength(1);
    expect(billingRows[0]?.plan).toBe('free');
  });

  it('enforces closed sign-ups in production, allows allowlisted and existing users', async () => {
    const { sender, messages, extractCode } = createCapturingSender();
    const auth = createAuth({
      db,
      env: 'production',
      secret: TEST_SECRET,
      sender,
      allowlist: 'allowed@example.com',
    });
    const app = createApp({
      db,
      env: 'production',
      auth: () => auth,
    });

    const prodHeaders = {
      'content-type': 'application/json',
      host: 'mahere-prod.netlify.app',
      origin: 'https://mahere-prod.netlify.app',
      'x-nf-client-connection-ip': '198.51.100.2',
    };

    // 1. Non-allowlisted new email: sendVerificationOTP silently skips delivery
    const blockedSend = await app.request(
      'https://mahere-prod.netlify.app/api/auth/email-otp/send-verification-otp',
      {
        method: 'POST',
        headers: prodHeaders,
        body: JSON.stringify({ email: 'stranger@example.com', type: 'sign-in' }),
      },
    );
    expect(blockedSend.status).toBe(200);
    expect(messages).toHaveLength(0);

    // Even with a valid OTP token, user.create.before blocks with 403 signups_closed
    const generatedOtp = await auth.api.createVerificationOTP({
      body: { email: 'stranger@example.com', type: 'sign-in' },
      headers: new Headers({ host: 'mahere-prod.netlify.app' }),
    });
    const blockedSignIn = await app.request(
      'https://mahere-prod.netlify.app/api/auth/sign-in/email-otp',
      {
        method: 'POST',
        headers: prodHeaders,
        body: JSON.stringify({ email: 'stranger@example.com', otp: generatedOtp }),
      },
    );
    expect(blockedSignIn.status).toBe(403);
    expect(await blockedSignIn.json()).toMatchObject({ code: 'signups_closed' });

    const strangerUsers = await db
      .select()
      .from(user)
      .where(eq(user.email, 'stranger@example.com'));
    expect(strangerUsers).toHaveLength(0);

    // 2. Allowlisted email succeeds
    const allowedSend = await app.request(
      'https://mahere-prod.netlify.app/api/auth/email-otp/send-verification-otp',
      {
        method: 'POST',
        headers: { ...prodHeaders, 'x-nf-client-connection-ip': '198.51.100.3' },
        body: JSON.stringify({ email: 'allowed@example.com', type: 'sign-in' }),
      },
    );
    expect(allowedSend.status).toBe(200);
    expect(messages).toHaveLength(1);

    const allowedSignIn = await app.request(
      'https://mahere-prod.netlify.app/api/auth/sign-in/email-otp',
      {
        method: 'POST',
        headers: { ...prodHeaders, 'x-nf-client-connection-ip': '198.51.100.3' },
        body: JSON.stringify({ email: 'allowed@example.com', otp: extractCode() }),
      },
    );
    expect(allowedSignIn.status).toBe(200);

    // 3. Existing non-allowlisted user can still sign in
    await db.insert(user).values({
      id: 'existing-prod-user',
      name: 'Existing',
      email: 'existing@example.com',
      emailVerified: true,
    });
    const existingSend = await app.request(
      'https://mahere-prod.netlify.app/api/auth/email-otp/send-verification-otp',
      {
        method: 'POST',
        headers: { ...prodHeaders, 'x-nf-client-connection-ip': '198.51.100.4' },
        body: JSON.stringify({ email: 'existing@example.com', type: 'sign-in' }),
      },
    );
    expect(existingSend.status).toBe(200);
    expect(messages).toHaveLength(2);

    const existingSignIn = await app.request(
      'https://mahere-prod.netlify.app/api/auth/sign-in/email-otp',
      {
        method: 'POST',
        headers: { ...prodHeaders, 'x-nf-client-connection-ip': '198.51.100.4' },
        body: JSON.stringify({ email: 'existing@example.com', otp: extractCode() }),
      },
    );
    expect(existingSignIn.status).toBe(200);
  });

  it('allows app_meta signups row to override defaults in both directions', async () => {
    // Closed in development
    await db.insert(appMeta).values({ key: 'signups', value: { mode: 'closed' } });
    const devCapture = createCapturingSender();
    const devApp = createApp({
      db,
      env: 'development',
      auth: { secret: TEST_SECRET, sender: devCapture.sender },
    });

    const closedDevRes = await devApp.request(
      'http://localhost/api/auth/email-otp/send-verification-otp',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost',
          'x-nf-client-connection-ip': '198.51.100.5',
        },
        body: JSON.stringify({ email: 'closed-dev@example.com', type: 'sign-in' }),
      },
    );
    expect(closedDevRes.status).toBe(200);
    expect(devCapture.messages).toHaveLength(0);

    // Open in production
    await db
      .update(appMeta)
      .set({ value: { mode: 'open' } })
      .where(eq(appMeta.key, 'signups'));
    const prodCapture = createCapturingSender();
    const prodApp = createApp({
      db,
      env: 'production',
      auth: { secret: TEST_SECRET, sender: prodCapture.sender },
    });

    const openProdSend = await prodApp.request(
      'https://mahere-prod.netlify.app/api/auth/email-otp/send-verification-otp',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          host: 'mahere-prod.netlify.app',
          origin: 'https://mahere-prod.netlify.app',
          'x-nf-client-connection-ip': '198.51.100.6',
        },
        body: JSON.stringify({ email: 'open-prod@example.com', type: 'sign-in' }),
      },
    );
    expect(openProdSend.status).toBe(200);
    expect(prodCapture.messages).toHaveLength(1);

    const openProdSignIn = await prodApp.request(
      'https://mahere-prod.netlify.app/api/auth/sign-in/email-otp',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          host: 'mahere-prod.netlify.app',
          origin: 'https://mahere-prod.netlify.app',
          'x-nf-client-connection-ip': '198.51.100.6',
        },
        body: JSON.stringify({ email: 'open-prod@example.com', otp: prodCapture.extractCode() }),
      },
    );
    expect(openProdSignIn.status).toBe(200);
  });

  it('rate-limits the 4th OTP send within 60 seconds with 429', async () => {
    const { sender } = createCapturingSender();
    const app = createApp({
      db,
      env: 'development',
      auth: { secret: TEST_SECRET, sender },
    });

    const sendOnce = () =>
      app.request('http://localhost/api/auth/email-otp/send-verification-otp', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost',
          'x-nf-client-connection-ip': '198.51.100.7',
        },
        body: JSON.stringify({ email: 'ratelimit@example.com', type: 'sign-in' }),
      });

    expect((await sendOnce()).status).toBe(200);
    expect((await sendOnce()).status).toBe(200);
    expect((await sendOnce()).status).toBe(200);
    expect((await sendOnce()).status).toBe(429);
  });

  it('returns TOO_MANY_ATTEMPTS after three wrong OTP codes', async () => {
    const { sender } = createCapturingSender();
    const app = createApp({
      db,
      env: 'development',
      auth: { secret: TEST_SECRET, sender },
    });

    const email = 'attempts@example.com';
    const sendRes = await app.request('http://localhost/api/auth/email-otp/send-verification-otp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://localhost',
        'x-nf-client-connection-ip': '198.51.100.8',
      },
      body: JSON.stringify({ email, type: 'sign-in' }),
    });
    expect(sendRes.status).toBe(200);

    const submitWrong = () =>
      app.request('http://localhost/api/auth/sign-in/email-otp', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost',
          'x-nf-client-connection-ip': '198.51.100.8',
        },
        body: JSON.stringify({ email, otp: '000000' }),
      });

    expect((await submitWrong()).status).toBe(400);
    expect((await submitWrong()).status).toBe(400);
    expect((await submitWrong()).status).toBe(400);

    const fourth = await submitWrong();
    expect(fourth.status).toBe(403);
    expect(await fourth.json()).toMatchObject({ code: 'TOO_MANY_ATTEMPTS' });
  });

  it('rejects requests with an unlisted Host header', async () => {
    const { sender } = createCapturingSender();
    const app = createApp({
      db,
      env: 'development',
      auth: { secret: TEST_SECRET, sender },
    });

    const res = await app.request('https://evil.example.com/api/auth/get-session', {
      headers: { host: 'evil.example.com' },
    });

    expect(res.status).toBeGreaterThanOrEqual(400);
  });
});
