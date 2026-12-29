import { resolve } from 'node:path';
import { NetlifyDB } from '@netlify/database-dev';
import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AUTH_INTENT_HEADER, FIRST_NAME_MAX_LENGTH } from '../../shared/auth.js';
import { createDb, type AppDb } from '../db/client.js';
import { appMeta, billingAccounts, rateLimit, session, statuses, user } from '../db/schema.js';
import type { EmailMessage, EmailSender } from '../email/sender.js';
import { createApp } from '../http/app.js';
import { createSignedInCookie } from '../testing/auth.js';
import { createAuth, SESSION_EXPIRES_IN } from './auth.js';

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

  it('completes sign-up intent OTP flow, trims first name, seeds defaults, and serves /api/app/me', async () => {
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
        [AUTH_INTENT_HEADER]: 'sign-up',
      },
      body: JSON.stringify({ email, type: 'sign-in' }),
    });

    expect(sendRes.status).toBe(200);
    expect(messages).toHaveLength(1);
    expect(messages[0]?.subject).toBe('Your Mahere sign-up code');
    const otp = extractCode();

    const signUpRes = await app.request('http://localhost/api/auth/sign-in/email-otp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://localhost',
        'x-nf-client-connection-ip': '198.51.100.1',
      },
      body: JSON.stringify({ email, otp, name: '  Ash  ' }),
    });

    expect(signUpRes.status).toBe(200);
    const cookie = extractCookieHeader(signUpRes);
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
    expect(meBody.user.name).toBe('Ash');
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

  it('sends nothing and creates no user for unknown emails on sign-in intent or missing header', async () => {
    const { sender, messages } = createCapturingSender();
    const app = createApp({
      db,
      env: 'development',
      auth: { secret: TEST_SECRET, sender },
    });

    const signInIntentRes = await app.request(
      'http://localhost/api/auth/email-otp/send-verification-otp',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost',
          'x-nf-client-connection-ip': '198.51.100.11',
          [AUTH_INTENT_HEADER]: 'sign-in',
        },
        body: JSON.stringify({ email: 'unknown-signin@example.com', type: 'sign-in' }),
      },
    );
    expect(signInIntentRes.status).toBe(200);
    expect(await signInIntentRes.json()).toEqual({ success: true });

    const missingHeaderRes = await app.request(
      'http://localhost/api/auth/email-otp/send-verification-otp',
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost',
          'x-nf-client-connection-ip': '198.51.100.12',
        },
        body: JSON.stringify({ email: 'unknown-noheader@example.com', type: 'sign-in' }),
      },
    );
    expect(missingHeaderRes.status).toBe(200);
    expect(await missingHeaderRes.json()).toEqual({ success: true });
    expect(messages).toHaveLength(0);

    expect(
      await db.select().from(user).where(eq(user.email, 'unknown-signin@example.com')),
    ).toHaveLength(0);
    expect(
      await db.select().from(user).where(eq(user.email, 'unknown-noheader@example.com')),
    ).toHaveLength(0);
  });

  it('rejects unknown email OTP verification without a valid first name with 400 first_name_required', async () => {
    const { sender, extractCode } = createCapturingSender();
    const app = createApp({
      db,
      env: 'development',
      auth: { secret: TEST_SECRET, sender },
    });

    const cases: Array<{ email: string; ip: string; name?: string }> = [
      { email: 'noname@example.com', ip: '198.51.100.21' },
      { email: 'whitespace@example.com', ip: '198.51.100.22', name: '   ' },
      {
        email: 'toolong@example.com',
        ip: '198.51.100.23',
        name: 'a'.repeat(FIRST_NAME_MAX_LENGTH + 1),
      },
    ];

    for (const testCase of cases) {
      const sendRes = await app.request(
        'http://localhost/api/auth/email-otp/send-verification-otp',
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            origin: 'http://localhost',
            'x-nf-client-connection-ip': testCase.ip,
            [AUTH_INTENT_HEADER]: 'sign-up',
          },
          body: JSON.stringify({ email: testCase.email, type: 'sign-in' }),
        },
      );
      expect(sendRes.status).toBe(200);

      const otp = extractCode();
      const verifyBody =
        testCase.name === undefined
          ? { email: testCase.email, otp }
          : { email: testCase.email, otp, name: testCase.name };

      const verifyRes = await app.request('http://localhost/api/auth/sign-in/email-otp', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'http://localhost',
          'x-nf-client-connection-ip': testCase.ip,
        },
        body: JSON.stringify(verifyBody),
      });

      expect(verifyRes.status).toBe(400);
      expect(await verifyRes.json()).toMatchObject({ code: 'first_name_required' });
      expect(await db.select().from(user).where(eq(user.email, testCase.email))).toHaveLength(0);
    }
  });

  it('sends existing-account copy on sign-up intent and preserves stored name on sign-in', async () => {
    const { sender, messages, extractCode } = createCapturingSender();
    const app = createApp({
      db,
      env: 'development',
      auth: { secret: TEST_SECRET, sender },
    });

    await db.insert(user).values({
      id: 'existing-signup-intent-user',
      name: 'Original',
      email: 'existing-signup@example.com',
      emailVerified: true,
    });

    const sendRes = await app.request('http://localhost/api/auth/email-otp/send-verification-otp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://localhost',
        'x-nf-client-connection-ip': '198.51.100.24',
        [AUTH_INTENT_HEADER]: 'sign-up',
      },
      body: JSON.stringify({ email: 'existing-signup@example.com', type: 'sign-in' }),
    });
    expect(sendRes.status).toBe(200);
    expect(messages).toHaveLength(1);
    expect(messages[0]?.subject).toBe('Your Mahere sign-in code');
    expect(messages[0]?.text).toContain('You already have a Mahere account');

    const verifyRes = await app.request('http://localhost/api/auth/sign-in/email-otp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://localhost',
        'x-nf-client-connection-ip': '198.51.100.24',
      },
      body: JSON.stringify({
        email: 'existing-signup@example.com',
        otp: extractCode(),
        name: 'Different',
      }),
    });
    expect(verifyRes.status).toBe(200);

    const stored = await db
      .select({ name: user.name })
      .from(user)
      .where(eq(user.email, 'existing-signup@example.com'));
    expect(stored[0]?.name).toBe('Original');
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

    // 1. Non-allowlisted new email with sign-up intent: sendVerificationOTP silently skips delivery
    const blockedSend = await app.request(
      'https://mahere-prod.netlify.app/api/auth/email-otp/send-verification-otp',
      {
        method: 'POST',
        headers: { ...prodHeaders, [AUTH_INTENT_HEADER]: 'sign-up' },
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
        body: JSON.stringify({
          email: 'stranger@example.com',
          otp: generatedOtp,
          name: 'Stranger',
        }),
      },
    );
    expect(blockedSignIn.status).toBe(403);
    expect(await blockedSignIn.json()).toMatchObject({ code: 'signups_closed' });

    const strangerUsers = await db
      .select()
      .from(user)
      .where(eq(user.email, 'stranger@example.com'));
    expect(strangerUsers).toHaveLength(0);

    // 2. Allowlisted email succeeds with sign-up intent + first name
    const allowedSend = await app.request(
      'https://mahere-prod.netlify.app/api/auth/email-otp/send-verification-otp',
      {
        method: 'POST',
        headers: {
          ...prodHeaders,
          'x-nf-client-connection-ip': '198.51.100.3',
          [AUTH_INTENT_HEADER]: 'sign-up',
        },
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
        body: JSON.stringify({ email: 'allowed@example.com', otp: extractCode(), name: 'Allowed' }),
      },
    );
    expect(allowedSignIn.status).toBe(200);

    // 3. Existing non-allowlisted user can still sign in with sign-in intent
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
        headers: {
          ...prodHeaders,
          'x-nf-client-connection-ip': '198.51.100.4',
          [AUTH_INTENT_HEADER]: 'sign-in',
        },
        body: JSON.stringify({ email: 'existing@example.com', type: 'sign-in' }),
      },
    );
    expect(existingSend.status).toBe(200);
    expect(messages).toHaveLength(2);
    expect(messages[1]?.subject).toBe('Your Mahere sign-in code');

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
          [AUTH_INTENT_HEADER]: 'sign-up',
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
          [AUTH_INTENT_HEADER]: 'sign-up',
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
        body: JSON.stringify({
          email: 'open-prod@example.com',
          otp: prodCapture.extractCode(),
          name: 'Open',
        }),
      },
    );
    expect(openProdSignIn.status).toBe(200);
  });

  it('issues 30-day rolling sessions with cookie cache and extends only after updateAge', async () => {
    const { sender, extractCode } = createCapturingSender();
    const app = createApp({
      db,
      env: 'development',
      auth: { secret: TEST_SECRET, sender },
    });

    const email = 'rolling@example.com';
    await app.request('http://localhost/api/auth/email-otp/send-verification-otp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://localhost',
        'x-nf-client-connection-ip': '198.51.100.30',
        [AUTH_INTENT_HEADER]: 'sign-up',
      },
      body: JSON.stringify({ email, type: 'sign-in' }),
    });

    const signUpRes = await app.request('http://localhost/api/auth/sign-in/email-otp', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'http://localhost',
        'x-nf-client-connection-ip': '198.51.100.30',
      },
      body: JSON.stringify({ email, otp: extractCode(), name: 'Rolling' }),
    });
    expect(signUpRes.status).toBe(200);

    const setCookies = signUpRes.headers.getSetCookie();
    expect(setCookies.some((c) => c.startsWith('mahere.session_token='))).toBe(true);
    expect(setCookies.some((c) => c.startsWith('mahere.session_data='))).toBe(true);
    const cookie = extractCookieHeader(signUpRes);

    const getSessionRes = await app.request(
      'http://localhost/api/auth/get-session?disableCookieCache=true',
      { headers: { cookie } },
    );
    expect(getSessionRes.status).toBe(200);
    const sessionBody = (await getSessionRes.json()) as {
      session: { id: string; expiresAt: string };
    };
    const initialExpiresAt = new Date(sessionBody.session.expiresAt).getTime();
    const expected30d = Date.now() + SESSION_EXPIRES_IN * 1000;
    expect(Math.abs(initialExpiresAt - expected30d)).toBeLessThan(60_000);

    // A session less than 1 day old is not rewritten
    const freshCheckRes = await app.request(
      'http://localhost/api/auth/get-session?disableCookieCache=true',
      { headers: { cookie } },
    );
    expect(freshCheckRes.status).toBe(200);
    const freshRows = await db
      .select({ expiresAt: session.expiresAt })
      .from(session)
      .where(eq(session.id, sessionBody.session.id));
    expect(freshRows[0]?.expiresAt.getTime()).toBe(initialExpiresAt);

    // Backdate updatedAt and expiresAt by > 1 day so rolling refresh triggers
    const twoDaysMs = 2 * 24 * 60 * 60 * 1000;
    const backdatedUpdatedAt = new Date(Date.now() - twoDaysMs);
    const backdatedExpiresAt = new Date(initialExpiresAt - twoDaysMs);
    await db
      .update(session)
      .set({ updatedAt: backdatedUpdatedAt, expiresAt: backdatedExpiresAt })
      .where(eq(session.id, sessionBody.session.id));

    const refreshedRes = await app.request(
      'http://localhost/api/auth/get-session?disableCookieCache=true',
      { headers: { cookie } },
    );
    expect(refreshedRes.status).toBe(200);
    const refreshedCookies = refreshedRes.headers.getSetCookie();
    expect(refreshedCookies.some((c) => c.startsWith('mahere.session_token='))).toBe(true);

    const refreshedBody = (await refreshedRes.json()) as {
      session: { expiresAt: string };
    };
    const extendedExpiresAt = new Date(refreshedBody.session.expiresAt).getTime();
    expect(extendedExpiresAt).toBeGreaterThan(backdatedExpiresAt.getTime());
    expect(Math.abs(extendedExpiresAt - (Date.now() + SESSION_EXPIRES_IN * 1000))).toBeLessThan(
      60_000,
    );
  });

  it('trims and saves a valid name on update-user, and /api/app/me returns it with the re-set cookie', async () => {
    const email = 'rename@example.com';
    const { app, cookie } = await createSignedInCookie(db, email);

    const updateRes = await app.request('http://localhost/api/auth/update-user', {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'http://localhost', cookie },
      body: JSON.stringify({ name: '  Aroha  ' }),
    });
    expect(updateRes.status).toBe(200);

    const stored = await db.select({ name: user.name }).from(user).where(eq(user.email, email));
    expect(stored[0]?.name).toBe('Aroha');

    const updatedCookie = extractCookieHeader(updateRes);
    expect(updatedCookie).toContain('mahere.session_data=');
    const meRes = await app.request('http://localhost/api/app/me', {
      headers: { cookie: updatedCookie },
    });
    expect(meRes.status).toBe(200);
    expect(await meRes.json()).toMatchObject({ user: { email, name: 'Aroha' } });
  });

  it('rejects blank, too long, and control-character names on update-user', async () => {
    const email = 'rename-invalid@example.com';
    const { app, cookie } = await createSignedInCookie(db, email);
    const updateUser = (body: Record<string, unknown>) =>
      app.request('http://localhost/api/auth/update-user', {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: 'http://localhost', cookie },
        body: JSON.stringify(body),
      });

    for (const name of ['   ', 'a'.repeat(FIRST_NAME_MAX_LENGTH + 1), 'As\u0007h']) {
      const res = await updateUser({ name });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({
        code: 'first_name_required',
        message: 'Please enter your first name.',
      });
    }

    const imageOnlyRes = await updateUser({ image: 'https://example.com/avatar.png' });
    expect(imageOnlyRes.status).toBe(200);

    const stored = await db
      .select({ name: user.name, image: user.image })
      .from(user)
      .where(eq(user.email, email));
    expect(stored[0]).toEqual({ name: 'Test', image: 'https://example.com/avatar.png' });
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
        [AUTH_INTENT_HEADER]: 'sign-up',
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
