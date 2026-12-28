import { AUTH_INTENT_HEADER } from '../../shared/auth.js';
import type { AppDb } from '../db/client.js';
import type { EmailMessage, EmailSender } from '../email/sender.js';
import { createApp } from '../http/app.js';

export const TEST_SECRET = 'test-secret-with-at-least-32-characters-654321';

let ipCounter = 10;

export const createSignedInCookie = async (db: AppDb, email: string) => {
  const clientIp = `203.0.113.${++ipCounter}`;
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
      'x-nf-client-connection-ip': clientIp,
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
      'x-nf-client-connection-ip': clientIp,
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
