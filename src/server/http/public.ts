import { Hono } from 'hono';
import type { Auth } from '../auth/auth.js';
import type { AppDb } from '../db/client.js';
import { requireSameOrigin, requireSession, type AppVariables } from './middleware/session.js';

export interface CreatePublicRoutesOptions {
  resolveDb: () => AppDb;
  resolveAuth: () => Auth;
}

export const createPublicRoutes = ({ resolveAuth }: CreatePublicRoutesOptions) => {
  const router = new Hono<{ Variables: AppVariables }>();

  router.use('*', requireSameOrigin);
  router.use('*', requireSession(resolveAuth));

  router.all('*', (c) => c.json({ error: { code: 'not_found', message: 'Not found' } }, 404));

  return router;
};
