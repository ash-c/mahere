import { Hono } from 'hono';
import {
  createStatusInputSchema,
  deleteStatusInputSchema,
  reorderStatusesInputSchema,
  updateStatusInputSchema,
} from '../../../shared/statuses.js';
import type { AppDb } from '../../db/client.js';
import {
  createTemplateStatus,
  deleteTemplateStatus,
  listTemplateStatuses,
  reorderTemplateStatuses,
  serializeStatus,
  updateTemplateStatus,
} from '../../services/statuses.js';
import type { AppVariables } from '../middleware/session.js';
import { parseBody, parseQuery } from '../validation.js';

export const createStatusTemplateRoutes = (resolveDb: () => AppDb) => {
  const router = new Hono<{ Variables: AppVariables }>();

  router.get('/', async (c) => {
    const user = c.get('user');
    const rows = await listTemplateStatuses(resolveDb(), user.id);
    return c.json({ statuses: rows.map(serializeStatus) }, 200);
  });

  router.post('/', async (c) => {
    const user = c.get('user');
    const body = await parseBody(c, createStatusInputSchema);
    const row = await createTemplateStatus(resolveDb(), user.id, body);
    return c.json(serializeStatus(row), 201);
  });

  router.post('/reorder', async (c) => {
    const user = c.get('user');
    const body = await parseBody(c, reorderStatusesInputSchema);
    const rows = await reorderTemplateStatuses(resolveDb(), user.id, body);
    return c.json({ statuses: rows.map(serializeStatus) }, 200);
  });

  router.patch('/:status', async (c) => {
    const user = c.get('user');
    const body = await parseBody(c, updateStatusInputSchema);
    const row = await updateTemplateStatus(resolveDb(), user.id, c.req.param('status'), body);
    return c.json(serializeStatus(row), 200);
  });

  router.delete('/:status', async (c) => {
    const user = c.get('user');
    const query = parseQuery(c, deleteStatusInputSchema);
    await deleteTemplateStatus(resolveDb(), user.id, c.req.param('status'), query);
    return c.body(null, 204);
  });

  return router;
};
