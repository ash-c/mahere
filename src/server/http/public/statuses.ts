import { Hono } from 'hono';
import {
  createStatusInputSchema,
  deleteStatusInputSchema,
  reorderStatusesInputSchema,
  updateStatusInputSchema,
} from '../../../shared/statuses.js';
import type { AppDb } from '../../db/client.js';
import {
  createProjectStatus,
  deleteProjectStatus,
  listProjectStatuses,
  reorderProjectStatuses,
  serializeStatus,
  updateProjectStatus,
} from '../../services/statuses.js';
import type { AppVariables } from '../middleware/session.js';
import { parseBody, parseQuery } from '../validation.js';

export const createProjectStatusRoutes = (resolveDb: () => AppDb) => {
  const router = new Hono<{ Variables: AppVariables }>();

  router.get('/:project/statuses', async (c) => {
    const user = c.get('user');
    const rows = await listProjectStatuses(resolveDb(), user.id, c.req.param('project'));
    return c.json({ statuses: rows.map(serializeStatus) }, 200);
  });

  router.post('/:project/statuses', async (c) => {
    const user = c.get('user');
    const body = await parseBody(c, createStatusInputSchema);
    const row = await createProjectStatus(resolveDb(), user.id, c.req.param('project'), body);
    return c.json(serializeStatus(row), 201);
  });

  router.post('/:project/statuses/reorder', async (c) => {
    const user = c.get('user');
    const body = await parseBody(c, reorderStatusesInputSchema);
    const rows = await reorderProjectStatuses(resolveDb(), user.id, c.req.param('project'), body);
    return c.json({ statuses: rows.map(serializeStatus) }, 200);
  });

  router.patch('/:project/statuses/:status', async (c) => {
    const user = c.get('user');
    const body = await parseBody(c, updateStatusInputSchema);
    const row = await updateProjectStatus(
      resolveDb(),
      user.id,
      c.req.param('project'),
      c.req.param('status'),
      body,
    );
    return c.json(serializeStatus(row), 200);
  });

  router.delete('/:project/statuses/:status', async (c) => {
    const user = c.get('user');
    const query = parseQuery(c, deleteStatusInputSchema);
    await deleteProjectStatus(
      resolveDb(),
      user.id,
      c.req.param('project'),
      c.req.param('status'),
      query,
    );
    return c.body(null, 204);
  });

  return router;
};
