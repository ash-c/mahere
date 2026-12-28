import { Hono } from 'hono';
import type { Auth } from '../auth/auth.js';
import type { AppDb } from '../db/client.js';
import { requireSameOrigin, requireSession, type AppVariables } from './middleware/session.js';
import { createProjectRoutes } from './public/projects.js';

export interface CreatePublicRoutesOptions {
  resolveDb: () => AppDb;
  resolveAuth: () => Auth;
}

export const createPublicRoutes = ({ resolveDb, resolveAuth }: CreatePublicRoutesOptions) => {
  const router = new Hono<{ Variables: AppVariables }>();

  router.use('*', requireSameOrigin);
  router.use('*', requireSession(resolveAuth));

  router.route('/projects', createProjectRoutes(resolveDb));

  router.all('*', (c) => c.json({ error: { code: 'not_found', message: 'Not found' } }, 404));

  return router;
};
