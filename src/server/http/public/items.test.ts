import { resolve } from 'node:path';
import { NetlifyDB } from '@netlify/database-dev';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { apiErrorSchema } from '../../../shared/errors.js';
import { itemListResponseSchema, itemSchema } from '../../../shared/items.js';
import { projectSchema } from '../../../shared/projects.js';
import { statusListResponseSchema } from '../../../shared/statuses.js';
import { createDb, type AppDb } from '../../db/client.js';
import { projects } from '../../db/schema.js';
import { createSignedInCookie, TEST_SECRET } from '../../testing/auth.js';
import { createApp } from '../app.js';

const migrationsDir = resolve(process.cwd(), 'netlify/database/migrations');

describe('HTTP /api/v1 statuses and items', () => {
  let netlifyDb: NetlifyDB;
  let db: AppDb;

  beforeAll(async () => {
    netlifyDb = new NetlifyDB({ logger: () => undefined });
    const connectionString = await netlifyDb.start();
    await netlifyDb.applyMigrations(migrationsDir);
    db = createDb(connectionString);
  });

  afterAll(async () => {
    if ('$client' in db && 'end' in db.$client && typeof db.$client.end === 'function') {
      await db.$client.end();
    }
    await netlifyDb.stop();
  });

  it('requires authentication and same-origin on status and item routes', async () => {
    const app = createApp({ db, env: 'development', auth: { secret: TEST_SECRET } });

    for (const path of [
      '/api/v1/projects/WEB/statuses',
      '/api/v1/projects/WEB/items',
      '/api/v1/items/WEB-1',
    ]) {
      const res = await app.request(`http://localhost${path}`);
      expect(res.status).toBe(401);
      expect(apiErrorSchema.parse(await res.json()).error.code).toBe('unauthenticated');
    }

    const csrfRes = await app.request('http://localhost/api/v1/projects/WEB/items', {
      method: 'POST',
      headers: {
        origin: 'https://evil.example.com',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ title: 'Blocked' }),
    });
    expect(csrfRes.status).toBe(403);
    expect(apiErrorSchema.parse(await csrfRes.json()).error.code).toBe('csrf_failed');
  });

  it('handles GET statuses and full item CRUD, filters, move, and error responses', async () => {
    const { app, cookie } = await createSignedInCookie(db, 'http-items@example.com');
    const authHeaders = {
      cookie,
      origin: 'http://localhost',
      'content-type': 'application/json',
    };

    const projRes = await app.request('http://localhost/api/v1/projects', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ key: 'WEB', name: 'Website' }),
    });
    expect(projRes.status).toBe(201);
    const project = projectSchema.parse(await projRes.json());

    // GET /projects/:project/statuses
    const statusesRes = await app.request('http://localhost/api/v1/projects/web/statuses', {
      headers: { cookie },
    });
    expect(statusesRes.status).toBe(200);
    const { statuses: resolvedStatuses } = statusListResponseSchema.parse(await statusesRes.json());
    expect(resolvedStatuses.map((s) => s.key)).toEqual([
      'backlog',
      'todo',
      'in_progress',
      'done',
      'cancelled',
    ]);

    // POST /projects/:project/items -> 201
    const createRes = await app.request(`http://localhost/api/v1/projects/${project.id}/items`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        title: 'Build 100% tested API',
        description: 'With fractional indexing',
        priority: 3,
        dueOn: '2026-12-31',
      }),
    });
    expect(createRes.status).toBe(201);
    const item1 = itemSchema.parse(await createRes.json());
    expect(item1.ref).toBe('WEB-1');
    expect(item1.status.key).toBe('backlog');
    expect(item1.completedAt).toBeNull();

    // Reject both statusKey and statusId -> 400
    const bothStatusRes = await app.request('http://localhost/api/v1/projects/WEB/items', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        title: 'Invalid',
        statusKey: 'todo',
        statusId: resolvedStatuses[0]!.id,
      }),
    });
    expect(bothStatusRes.status).toBe(400);
    expect(apiErrorSchema.parse(await bothStatusRes.json()).error.code).toBe('validation_error');

    // Create a second item in todo
    const create2Res = await app.request('http://localhost/api/v1/projects/web/items', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ title: 'Second task', statusKey: 'todo', priority: 1 }),
    });
    expect(create2Res.status).toBe(201);
    const item2 = itemSchema.parse(await create2Res.json());
    expect(item2.ref).toBe('WEB-2');

    // GET /projects/:project/items with filters
    const listAllRes = await app.request('http://localhost/api/v1/projects/WEB/items', {
      headers: { cookie },
    });
    expect(listAllRes.status).toBe(200);
    expect(itemListResponseSchema.parse(await listAllRes.json()).items).toHaveLength(2);

    const listQueryRes = await app.request(
      'http://localhost/api/v1/projects/WEB/items?priority=3&q=100%25',
      { headers: { cookie } },
    );
    expect(listQueryRes.status).toBe(200);
    const filtered = itemListResponseSchema.parse(await listQueryRes.json()).items;
    expect(filtered.map((i) => i.ref)).toEqual(['WEB-1']);

    const badPriorityRes = await app.request(
      'http://localhost/api/v1/projects/WEB/items?priority=9',
      { headers: { cookie } },
    );
    expect(badPriorityRes.status).toBe(400);

    // GET /items/:item by UUID and lowercase ref
    const byIdRes = await app.request(`http://localhost/api/v1/items/${item1.id}`, {
      headers: { cookie },
    });
    expect(byIdRes.status).toBe(200);
    expect(itemSchema.parse(await byIdRes.json()).ref).toBe('WEB-1');

    const byRefRes = await app.request('http://localhost/api/v1/items/web-1', {
      headers: { cookie },
    });
    expect(byRefRes.status).toBe(200);
    expect(itemSchema.parse(await byRefRes.json()).id).toBe(item1.id);

    // PATCH /items/:item
    const patchRes = await app.request('http://localhost/api/v1/items/web-1', {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ title: 'Renamed API task', priority: 4 }),
    });
    expect(patchRes.status).toBe(200);
    const patched = itemSchema.parse(await patchRes.json());
    expect(patched.title).toBe('Renamed API task');
    expect(patched.priority).toBe(4);

    // Empty PATCH -> 400
    const emptyPatchRes = await app.request('http://localhost/api/v1/items/WEB-1', {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({}),
    });
    expect(emptyPatchRes.status).toBe(400);

    // POST /items/:item/move -> done (completedAt set), then back to todo (completedAt null)
    const moveDoneRes = await app.request(`http://localhost/api/v1/items/${item1.id}/move`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ statusKey: 'done' }),
    });
    expect(moveDoneRes.status).toBe(200);
    const movedDone = itemSchema.parse(await moveDoneRes.json());
    expect(movedDone.status.key).toBe('done');
    expect(movedDone.completedAt).not.toBeNull();

    const moveTodoRes = await app.request('http://localhost/api/v1/items/WEB-1/move', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ statusKey: 'todo', beforeItemId: item2.id }),
    });
    expect(moveTodoRes.status).toBe(200);
    const movedTodo = itemSchema.parse(await moveTodoRes.json());
    expect(movedTodo.status.key).toBe('todo');
    expect(movedTodo.completedAt).toBeNull();
    expect(movedTodo.rank < item2.rank).toBe(true);

    // Locked project rejects writes with 403
    await db.update(projects).set({ lockedAt: new Date() }).where(eq(projects.id, project.id));
    const lockedMove = await app.request('http://localhost/api/v1/items/WEB-1/move', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ statusKey: 'done' }),
    });
    expect(lockedMove.status).toBe(403);
    expect(apiErrorSchema.parse(await lockedMove.json()).error.code).toBe('project_locked');

    // Unlock and DELETE /items/:item -> 204
    await db.update(projects).set({ lockedAt: null }).where(eq(projects.id, project.id));
    const delRes = await app.request('http://localhost/api/v1/items/web-1', {
      method: 'DELETE',
      headers: authHeaders,
    });
    expect(delRes.status).toBe(204);

    const afterDelRes = await app.request(`http://localhost/api/v1/items/${item1.id}`, {
      headers: { cookie },
    });
    expect(afterDelRes.status).toBe(404);
  });

  it('enforces cross-user isolation over HTTP', async () => {
    const owner = await createSignedInCookie(db, 'http-items-iso-owner@example.com');
    const other = await createSignedInCookie(db, 'http-items-iso-other@example.com');

    const ownerHeaders = {
      cookie: owner.cookie,
      origin: 'http://localhost',
      'content-type': 'application/json',
    };

    const projRes = await owner.app.request('http://localhost/api/v1/projects', {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ key: 'ISO', name: 'Isolated' }),
    });
    const project = projectSchema.parse(await projRes.json());

    const itemRes = await owner.app.request(
      `http://localhost/api/v1/projects/${project.id}/items`,
      {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({ title: 'Owner item' }),
      },
    );
    const item = itemSchema.parse(await itemRes.json());

    const otherStatuses = await other.app.request(
      `http://localhost/api/v1/projects/${project.id}/statuses`,
      { headers: { cookie: other.cookie } },
    );
    expect(otherStatuses.status).toBe(404);

    const otherList = await other.app.request(
      `http://localhost/api/v1/projects/${project.id}/items`,
      { headers: { cookie: other.cookie } },
    );
    expect(otherList.status).toBe(404);

    const otherGet = await other.app.request(`http://localhost/api/v1/items/${item.id}`, {
      headers: { cookie: other.cookie },
    });
    expect(otherGet.status).toBe(404);

    const otherRef = await other.app.request('http://localhost/api/v1/items/ISO-1', {
      headers: { cookie: other.cookie },
    });
    expect(otherRef.status).toBe(404);
  });
});
