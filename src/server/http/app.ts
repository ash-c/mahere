import { count } from 'drizzle-orm';
import { Hono } from 'hono';
import type { AppDb } from '../db/client.js';
import { appMeta } from '../db/schema.js';
import { createAppRoutes } from './app-routes/index.js';
import { createPublicRoutes } from './public.js';

export interface CreateAppOptions {
  db: AppDb | (() => AppDb);
  env?: string;
}

export const createApp = ({ db, env }: CreateAppOptions) => {
  const resolveDb = typeof db === 'function' ? db : () => db;
  const resolveEnv = () => env ?? process.env.MAHERE_ENV ?? 'development';

  const app = new Hono().basePath('/api');

  app.onError((_err, c) =>
    c.json({ error: { code: 'internal_error', message: 'Internal server error' } }, 500),
  );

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

  app.route('/v1', createPublicRoutes());
  app.route('/app', createAppRoutes());

  return app;
};
