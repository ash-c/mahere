import { count } from 'drizzle-orm';
import { Hono } from 'hono';
import { createAuth, type Auth } from '../auth/auth.js';
import type { AppDb } from '../db/client.js';
import { appMeta } from '../db/schema.js';
import { createConsoleSender, type EmailSender } from '../email/sender.js';
import { DomainError } from '../errors.js';
import { createAppRoutes } from './app-routes/index.js';
import { createPublicRoutes } from './public.js';

export interface CreateAppAuthOptions {
  secret?: string;
  sender?: EmailSender;
  allowlist?: string;
}

export interface CreateAppOptions {
  db: AppDb | (() => AppDb);
  env?: string;
  auth?: CreateAppAuthOptions | (() => Auth);
}

export const createApp = ({ db, env, auth }: CreateAppOptions) => {
  const resolveDb = typeof db === 'function' ? db : () => db;
  const resolveEnv = () => env ?? process.env.MAHERE_ENV ?? 'development';

  let cachedAuth: Auth | undefined;
  const resolveAuth = (): Auth => {
    if (!cachedAuth) {
      if (typeof auth === 'function') {
        cachedAuth = auth();
      } else {
        const secret = auth?.secret ?? process.env.BETTER_AUTH_SECRET;
        if (!secret) {
          throw new Error('BETTER_AUTH_SECRET is not configured');
        }
        cachedAuth = createAuth({
          db: resolveDb(),
          env: resolveEnv(),
          secret,
          sender: auth?.sender ?? createConsoleSender(),
          allowlist: auth?.allowlist ?? process.env.MAHERE_SIGNUP_ALLOWLIST,
        });
      }
    }
    return cachedAuth;
  };

  const app = new Hono().basePath('/api');

  app.onError((err, c) => {
    if (err instanceof DomainError) {
      return c.json({ error: { code: err.code, message: err.message } }, err.status);
    }
    console.error('[mahere:error]', err);
    return c.json({ error: { code: 'internal_error', message: 'Internal server error' } }, 500);
  });

  app.notFound((c) => c.json({ error: { code: 'not_found', message: 'Not found' } }, 404));

  app.get('/health', async (c) => {
    const currentEnv = resolveEnv();
    try {
      await resolveDb().select({ value: count() }).from(appMeta);
      return c.json({ status: 'ok', env: currentEnv, db: 'ok' }, 200);
    } catch {
      return c.json({ status: 'error', env: currentEnv, db: 'error' }, 503);
    }
  });

  app.on(['GET', 'POST'], '/auth/*', (c) => resolveAuth().handler(c.req.raw));

  app.route('/v1', createPublicRoutes());
  app.route('/app', createAppRoutes({ resolveDb, resolveAuth }));

  return app;
};
