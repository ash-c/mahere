import { Hono } from 'hono';
import {
  createItemInputSchema,
  listItemsQuerySchema,
  moveItemInputSchema,
  updateItemInputSchema,
} from '../../../shared/items.js';
import type { AppDb } from '../../db/client.js';
import {
  createItem,
  deleteItem,
  getItem,
  listItems,
  moveItem,
  serializeItem,
  updateItem,
} from '../../services/items.js';
import type { AppVariables } from '../middleware/session.js';
import { parseBody, parseQuery } from '../validation.js';

export const createProjectItemRoutes = (resolveDb: () => AppDb) => {
  const router = new Hono<{ Variables: AppVariables }>();

  router.get('/:project/items', async (c) => {
    const user = c.get('user');
    const query = parseQuery(c, listItemsQuerySchema);
    const rows = await listItems(resolveDb(), user.id, c.req.param('project'), query);
    return c.json({ items: rows.map(serializeItem) }, 200);
  });

  router.post('/:project/items', async (c) => {
    const user = c.get('user');
    const body = await parseBody(c, createItemInputSchema);
    const row = await createItem(resolveDb(), user.id, c.req.param('project'), body);
    return c.json(serializeItem(row), 201);
  });

  return router;
};

export const createItemRoutes = (resolveDb: () => AppDb) => {
  const router = new Hono<{ Variables: AppVariables }>();

  router.get('/:item', async (c) => {
    const user = c.get('user');
    const row = await getItem(resolveDb(), user.id, c.req.param('item'));
    return c.json(serializeItem(row), 200);
  });

  router.patch('/:item', async (c) => {
    const user = c.get('user');
    const body = await parseBody(c, updateItemInputSchema);
    const row = await updateItem(resolveDb(), user.id, c.req.param('item'), body);
    return c.json(serializeItem(row), 200);
  });

  router.post('/:item/move', async (c) => {
    const user = c.get('user');
    const body = await parseBody(c, moveItemInputSchema);
    const row = await moveItem(resolveDb(), user.id, c.req.param('item'), body);
    return c.json(serializeItem(row), 200);
  });

  router.delete('/:item', async (c) => {
    const user = c.get('user');
    await deleteItem(resolveDb(), user.id, c.req.param('item'));
    return c.body(null, 204);
  });

  return router;
};
