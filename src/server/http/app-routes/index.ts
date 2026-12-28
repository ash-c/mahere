import { Hono } from 'hono';
import type { Auth } from '../../auth/auth.js';
import type { AppDb } from '../../db/client.js';
import { ensureAccountDefaults, getAccountPlan } from '../../services/account-defaults.js';
import { requireSameOrigin, requireSession, type AppVariables } from '../middleware/session.js';
import { createStatusTemplateRoutes } from './status-template.js';

export interface CreateAppRoutesOptions {
  resolveDb: () => AppDb;
  resolveAuth: () => Auth;
}

export const createAppRoutes = ({ resolveDb, resolveAuth }: CreateAppRoutesOptions) => {
  const router = new Hono<{ Variables: AppVariables }>();

  router.use('*', requireSameOrigin);
  router.use('*', requireSession(resolveAuth));

  router.get('/me', async (c) => {
    const user = c.get('user');
    const db = resolveDb();
    await ensureAccountDefaults(db, user.id);
    const plan = await getAccountPlan(db, user.id);

    return c.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
      },
      plan,
    });
  });

  router.route('/status-template', createStatusTemplateRoutes(resolveDb));

  router.all('*', (c) => c.json({ error: { code: 'not_found', message: 'Not found' } }, 404));

  return router;
};
