import { Hono } from 'hono';
import {
  createProjectInputSchema,
  listProjectsQuerySchema,
  updateProjectInputSchema,
} from '../../../shared/projects.js';
import type { AppDb } from '../../db/client.js';
import {
  archiveProject,
  createProject,
  deleteProject,
  getProject,
  listProjects,
  serializeProject,
  unarchiveProject,
  updateProject,
} from '../../services/projects.js';
import type { AppVariables } from '../middleware/session.js';
import { parseBody, parseQuery } from '../validation.js';

export const createProjectRoutes = (resolveDb: () => AppDb) => {
  const router = new Hono<{ Variables: AppVariables }>();

  router.get('/', async (c) => {
    const user = c.get('user');
    const query = parseQuery(c, listProjectsQuerySchema);
    const rows = await listProjects(resolveDb(), user.id, query);
    return c.json({ projects: rows.map(serializeProject) }, 200);
  });

  router.post('/', async (c) => {
    const user = c.get('user');
    const body = await parseBody(c, createProjectInputSchema);
    const row = await createProject(resolveDb(), user.id, body);
    return c.json(serializeProject(row), 201);
  });

  router.get('/:project', async (c) => {
    const user = c.get('user');
    const row = await getProject(resolveDb(), user.id, c.req.param('project'));
    return c.json(serializeProject(row), 200);
  });

  router.patch('/:project', async (c) => {
    const user = c.get('user');
    const body = await parseBody(c, updateProjectInputSchema);
    const row = await updateProject(resolveDb(), user.id, c.req.param('project'), body);
    return c.json(serializeProject(row), 200);
  });

  router.post('/:project/archive', async (c) => {
    const user = c.get('user');
    const row = await archiveProject(resolveDb(), user.id, c.req.param('project'));
    return c.json(serializeProject(row), 200);
  });

  router.post('/:project/unarchive', async (c) => {
    const user = c.get('user');
    const row = await unarchiveProject(resolveDb(), user.id, c.req.param('project'));
    return c.json(serializeProject(row), 200);
  });

  router.delete('/:project', async (c) => {
    const user = c.get('user');
    await deleteProject(resolveDb(), user.id, c.req.param('project'));
    return c.body(null, 204);
  });

  return router;
};
