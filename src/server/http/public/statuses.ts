import { Hono } from 'hono';
import type { AppDb } from '../../db/client.js';
import { listProjectStatuses, serializeStatus } from '../../services/statuses.js';
import type { AppVariables } from '../middleware/session.js';

export const createProjectStatusRoutes = (resolveDb: () => AppDb) => {
  const router = new Hono<{ Variables: AppVariables }>();

  router.get('/:project/statuses', async (c) => {
    const user = c.get('user');
    const rows = await listProjectStatuses(resolveDb(), user.id, c.req.param('project'));
    return c.json({ statuses: rows.map(serializeStatus) }, 200);
  });

  return router;
};
