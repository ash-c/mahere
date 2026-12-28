import { resolve } from 'node:path';
import { NetlifyDB } from '@netlify/database-dev';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { apiErrorSchema } from '../../../shared/errors.js';
import { itemSchema } from '../../../shared/items.js';
import { projectSchema } from '../../../shared/projects.js';
import { statusListResponseSchema, statusSchema } from '../../../shared/statuses.js';
import { createDb, type AppDb } from '../../db/client.js';
import { billingAccounts, projects, user } from '../../db/schema.js';
import { createSignedInCookie, TEST_SECRET } from '../../testing/auth.js';
import { createApp } from '../app.js';

const migrationsDir = resolve(process.cwd(), 'netlify/database/migrations');

describe('HTTP /api/v1/projects/:project/statuses', () => {
  let netlifyDb: NetlifyDB;
  let db: AppDb;

  const upgradeToPro = async (email: string) => {
    const [row] = await db.select({ id: user.id }).from(user).where(eq(user.email, email));
    await db
      .update(billingAccounts)
      .set({ plan: 'pro' })
      .where(eq(billingAccounts.userId, row!.id));
  };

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

  it('requires authentication and same-origin CSRF checks on project status writes', async () => {
    const app = createApp({ db, env: 'development', auth: { secret: TEST_SECRET } });

    const unauthPost = await app.request('http://localhost/api/v1/projects/WEB/statuses', {
      method: 'POST',
      headers: { origin: 'http://localhost', 'content-type': 'application/json' },
      body: JSON.stringify({ key: 'qa', name: 'QA', category: 'started' }),
    });
    expect(unauthPost.status).toBe(401);
    expect(apiErrorSchema.parse(await unauthPost.json()).error.code).toBe('unauthenticated');

    const csrfPost = await app.request('http://localhost/api/v1/projects/WEB/statuses', {
      method: 'POST',
      headers: { origin: 'https://evil.example.com', 'content-type': 'application/json' },
      body: JSON.stringify({ key: 'qa', name: 'QA', category: 'started' }),
    });
    expect(csrfPost.status).toBe(403);
    expect(apiErrorSchema.parse(await csrfPost.json()).error.code).toBe('csrf_failed');
  });

  it('blocks all project status writes on Free tier with 403 customStatuses', async () => {
    const { app, cookie } = await createSignedInCookie(db, 'http-proj-status-free@example.com');
    const headers = {
      cookie,
      origin: 'http://localhost',
      'content-type': 'application/json',
    };

    const projRes = await app.request('http://localhost/api/v1/projects', {
      method: 'POST',
      headers,
      body: JSON.stringify({ key: 'FREE', name: 'Free Project' }),
    });
    expect(projRes.status).toBe(201);

    const postRes = await app.request('http://localhost/api/v1/projects/FREE/statuses', {
      method: 'POST',
      headers,
      body: JSON.stringify({ key: 'qa', name: 'QA', category: 'started' }),
    });
    expect(postRes.status).toBe(403);
    expect(apiErrorSchema.parse(await postRes.json()).error).toMatchObject({
      code: 'plan_required',
      entitlement: 'customStatuses',
    });

    const patchRes = await app.request('http://localhost/api/v1/projects/FREE/statuses/todo', {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ name: 'Ready' }),
    });
    expect(patchRes.status).toBe(403);
    expect(apiErrorSchema.parse(await patchRes.json()).error).toMatchObject({
      code: 'plan_required',
      entitlement: 'customStatuses',
    });

    const reorderRes = await app.request('http://localhost/api/v1/projects/FREE/statuses/reorder', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        statuses: ['todo', 'backlog', 'in_progress', 'done', 'cancelled'],
      }),
    });
    expect(reorderRes.status).toBe(403);
    expect(apiErrorSchema.parse(await reorderRes.json()).error).toMatchObject({
      code: 'plan_required',
      entitlement: 'customStatuses',
    });

    const deleteRes = await app.request(
      'http://localhost/api/v1/projects/FREE/statuses/backlog?reassignTo=todo',
      {
        method: 'DELETE',
        headers,
      },
    );
    expect(deleteRes.status).toBe(403);
    expect(apiErrorSchema.parse(await deleteRes.json()).error).toMatchObject({
      code: 'plan_required',
      entitlement: 'customStatuses',
    });
  });

  it('supports Pro copy-on-write PATCH, POST, reorder, and rollback on invariant failure', async () => {
    const email = 'http-proj-status-pro@example.com';
    const { app, cookie } = await createSignedInCookie(db, email);
    await upgradeToPro(email);

    const headers = {
      cookie,
      origin: 'http://localhost',
      'content-type': 'application/json',
    };

    const projRes = await app.request('http://localhost/api/v1/projects', {
      method: 'POST',
      headers,
      body: JSON.stringify({ key: 'COW', name: 'Copy On Write' }),
    });
    expect(projRes.status).toBe(201);
    const project = projectSchema.parse(await projRes.json());
    expect(project.statusesCustomizedAt).toBeNull();

    const initialRes = await app.request('http://localhost/api/v1/projects/cow/statuses', {
      headers: { cookie },
    });
    const initialStatuses = statusListResponseSchema.parse(await initialRes.json()).statuses;
    const tplByKey = new Map(initialStatuses.map((s) => [s.key, s]));

    const itemRes = await app.request('http://localhost/api/v1/projects/COW/items', {
      method: 'POST',
      headers,
      body: JSON.stringify({ title: 'Remap me', statusKey: 'backlog' }),
    });
    const createdItem = itemSchema.parse(await itemRes.json());
    expect(createdItem.status.id).toBe(tplByKey.get('backlog')!.id);

    // Failing invariant before customisation returns 422 and leaves project uncustomised
    const badInvariantRes = await app.request(
      'http://localhost/api/v1/projects/COW/statuses/done?reassignTo=todo',
      {
        method: 'DELETE',
        headers,
      },
    );
    expect(badInvariantRes.status).toBe(422);
    expect(apiErrorSchema.parse(await badInvariantRes.json()).error.code).toBe(
      'invalid_status_invariant',
    );

    const projAfterFailRes = await app.request(`http://localhost/api/v1/projects/${project.id}`, {
      headers: { cookie },
    });
    expect(projectSchema.parse(await projAfterFailRes.json()).statusesCustomizedAt).toBeNull();

    // PATCH using stale template UUID triggers copy-on-write -> 200
    const patchRes = await app.request(
      `http://localhost/api/v1/projects/COW/statuses/${tplByKey.get('todo')!.id}`,
      {
        method: 'PATCH',
        headers,
        body: JSON.stringify({ name: 'Up Next' }),
      },
    );
    expect(patchRes.status).toBe(200);
    const patchedTodo = statusSchema.parse(await patchRes.json());
    expect(patchedTodo.key).toBe('todo');
    expect(patchedTodo.name).toBe('Up Next');
    expect(patchedTodo.id).not.toBe(tplByKey.get('todo')!.id);

    const itemAfterCowRes = await app.request(`http://localhost/api/v1/items/${createdItem.id}`, {
      headers: { cookie },
    });
    const itemAfterCow = itemSchema.parse(await itemAfterCowRes.json());
    expect(itemAfterCow.status.key).toBe('backlog');
    expect(itemAfterCow.status.id).not.toBe(tplByKey.get('backlog')!.id);

    // POST create -> 201, duplicate -> 409
    const createRes = await app.request('http://localhost/api/v1/projects/COW/statuses', {
      method: 'POST',
      headers,
      body: JSON.stringify({ key: 'qa', name: 'QA', category: 'started' }),
    });
    expect(createRes.status).toBe(201);
    const createdStatus = statusSchema.parse(await createRes.json());
    expect(createdStatus.position).toBe(5);

    const dupRes = await app.request('http://localhost/api/v1/projects/COW/statuses', {
      method: 'POST',
      headers,
      body: JSON.stringify({ key: 'qa', name: 'QA 2', category: 'started' }),
    });
    expect(dupRes.status).toBe(409);
    expect(apiErrorSchema.parse(await dupRes.json()).error.code).toBe('conflict');

    // POST /reorder mixing stale template UUIDs, project UUID, and keys -> 200
    const reorderRes = await app.request('http://localhost/api/v1/projects/COW/statuses/reorder', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        statuses: [
          tplByKey.get('todo')!.id,
          'backlog',
          'in_progress',
          createdStatus.id,
          tplByKey.get('done')!.id,
          'cancelled',
        ],
      }),
    });
    expect(reorderRes.status).toBe(200);
    expect(
      statusListResponseSchema.parse(await reorderRes.json()).statuses.map((s) => s.key),
    ).toEqual(['todo', 'backlog', 'in_progress', 'qa', 'done', 'cancelled']);
  });

  it('supports Pro DELETE with stale template IDs and rejects locked project writes', async () => {
    const email = 'http-proj-status-del@example.com';
    const { app, cookie } = await createSignedInCookie(db, email);
    await upgradeToPro(email);

    const headers = {
      cookie,
      origin: 'http://localhost',
      'content-type': 'application/json',
    };

    const projRes = await app.request('http://localhost/api/v1/projects', {
      method: 'POST',
      headers,
      body: JSON.stringify({ key: 'DEL', name: 'Delete Status' }),
    });
    const project = projectSchema.parse(await projRes.json());

    const initialRes = await app.request('http://localhost/api/v1/projects/DEL/statuses', {
      headers: { cookie },
    });
    const tplByKey = new Map(
      statusListResponseSchema.parse(await initialRes.json()).statuses.map((s) => [s.key, s]),
    );

    const itemRes = await app.request('http://localhost/api/v1/projects/DEL/items', {
      method: 'POST',
      headers,
      body: JSON.stringify({ title: 'Reassign me', statusKey: 'backlog' }),
    });
    const createdItem = itemSchema.parse(await itemRes.json());

    // DELETE missing reassignTo -> 400
    const missingReassignRes = await app.request(
      'http://localhost/api/v1/projects/DEL/statuses/backlog',
      {
        method: 'DELETE',
        headers,
      },
    );
    expect(missingReassignRes.status).toBe(400);
    expect(apiErrorSchema.parse(await missingReassignRes.json()).error.code).toBe(
      'validation_error',
    );

    // DELETE using stale template UUIDs -> 204 and reassigns item to done with completedAt set
    const deleteRes = await app.request(
      `http://localhost/api/v1/projects/DEL/statuses/${tplByKey.get('backlog')!.id}?reassignTo=${tplByKey.get('done')!.id}`,
      {
        method: 'DELETE',
        headers,
      },
    );
    expect(deleteRes.status).toBe(204);

    const itemAfterDelRes = await app.request(`http://localhost/api/v1/items/${createdItem.id}`, {
      headers: { cookie },
    });
    const itemAfterDel = itemSchema.parse(await itemAfterDelRes.json());
    expect(itemAfterDel.status.key).toBe('done');
    expect(itemAfterDel.completedAt).not.toBeNull();

    // Locked project rejects writes -> 403 project_locked
    await db.update(projects).set({ lockedAt: new Date() }).where(eq(projects.id, project.id));
    const lockedRes = await app.request('http://localhost/api/v1/projects/DEL/statuses/todo', {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ name: 'Blocked' }),
    });
    expect(lockedRes.status).toBe(403);
    expect(apiErrorSchema.parse(await lockedRes.json()).error.code).toBe('project_locked');
  });

  it('enforces cross-user isolation on project status writes over HTTP', async () => {
    const ownerEmail = 'http-proj-status-iso-owner@example.com';
    const otherEmail = 'http-proj-status-iso-other@example.com';
    const owner = await createSignedInCookie(db, ownerEmail);
    const other = await createSignedInCookie(db, otherEmail);
    await upgradeToPro(ownerEmail);
    await upgradeToPro(otherEmail);

    const projRes = await owner.app.request('http://localhost/api/v1/projects', {
      method: 'POST',
      headers: {
        cookie: owner.cookie,
        origin: 'http://localhost',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ key: 'ISO', name: 'Isolated' }),
    });
    const project = projectSchema.parse(await projRes.json());

    const otherPostRes = await other.app.request(
      `http://localhost/api/v1/projects/${project.id}/statuses`,
      {
        method: 'POST',
        headers: {
          cookie: other.cookie,
          origin: 'http://localhost',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ key: 'qa', name: 'QA', category: 'started' }),
      },
    );
    expect(otherPostRes.status).toBe(404);
  });
});
