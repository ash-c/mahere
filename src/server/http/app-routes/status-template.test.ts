import { resolve } from 'node:path';
import { NetlifyDB } from '@netlify/database-dev';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { apiErrorSchema } from '../../../shared/errors.js';
import { projectSchema } from '../../../shared/projects.js';
import { statusListResponseSchema, statusSchema } from '../../../shared/statuses.js';
import { createDb, type AppDb } from '../../db/client.js';
import { billingAccounts, user } from '../../db/schema.js';
import { createSignedInCookie, TEST_SECRET } from '../../testing/auth.js';
import { createApp } from '../app.js';

const migrationsDir = resolve(process.cwd(), 'netlify/database/migrations');

describe('HTTP /api/app/status-template', () => {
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

  it('requires authentication, same-origin CSRF checks, and is never mounted on /api/v1', async () => {
    const app = createApp({ db, env: 'development', auth: { secret: TEST_SECRET } });

    const unauthRes = await app.request('http://localhost/api/app/status-template');
    expect(unauthRes.status).toBe(401);
    expect(apiErrorSchema.parse(await unauthRes.json()).error.code).toBe('unauthenticated');

    const csrfRes = await app.request('http://localhost/api/app/status-template', {
      method: 'POST',
      headers: {
        origin: 'https://evil.example.com',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ key: 'review', name: 'Review', category: 'started' }),
    });
    expect(csrfRes.status).toBe(403);
    expect(apiErrorSchema.parse(await csrfRes.json()).error.code).toBe('csrf_failed');

    const { app: authedApp, cookie } = await createSignedInCookie(
      db,
      'http-template-v1-check@example.com',
    );
    const v1Res = await authedApp.request('http://localhost/api/v1/status-template', {
      headers: { cookie },
    });
    expect(v1Res.status).toBe(404);
    expect(apiErrorSchema.parse(await v1Res.json()).error.code).toBe('not_found');
  });

  it('allows reads and rejects all writes with 403 customStatuses on Free tier', async () => {
    const { app, cookie } = await createSignedInCookie(db, 'http-template-free@example.com');
    const headers = {
      cookie,
      origin: 'http://localhost',
      'content-type': 'application/json',
    };

    const getRes = await app.request('http://localhost/api/app/status-template', {
      headers: { cookie },
    });
    expect(getRes.status).toBe(200);
    const { statuses } = statusListResponseSchema.parse(await getRes.json());
    expect(statuses.map((s) => s.key)).toEqual([
      'backlog',
      'todo',
      'in_progress',
      'done',
      'cancelled',
    ]);

    const postRes = await app.request('http://localhost/api/app/status-template', {
      method: 'POST',
      headers,
      body: JSON.stringify({ key: 'review', name: 'Review', category: 'started' }),
    });
    expect(postRes.status).toBe(403);
    expect(apiErrorSchema.parse(await postRes.json()).error).toMatchObject({
      code: 'plan_required',
      entitlement: 'customStatuses',
    });

    const patchRes = await app.request('http://localhost/api/app/status-template/todo', {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ name: 'Ready' }),
    });
    expect(patchRes.status).toBe(403);
    expect(apiErrorSchema.parse(await patchRes.json()).error).toMatchObject({
      code: 'plan_required',
      entitlement: 'customStatuses',
    });

    const reorderRes = await app.request('http://localhost/api/app/status-template/reorder', {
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
      'http://localhost/api/app/status-template/backlog?reassignTo=todo',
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

  it('supports full Pro template CRUD, live inheritance, and error status codes', async () => {
    const email = 'http-template-pro@example.com';
    const { app, cookie } = await createSignedInCookie(db, email);
    await upgradeToPro(email);

    const headers = {
      cookie,
      origin: 'http://localhost',
      'content-type': 'application/json',
    };

    // Create an inheriting project to observe live inheritance
    const projRes = await app.request('http://localhost/api/v1/projects', {
      method: 'POST',
      headers,
      body: JSON.stringify({ key: 'TPL', name: 'Template Project' }),
    });
    expect(projRes.status).toBe(201);
    const project = projectSchema.parse(await projRes.json());

    // POST -> 201
    const createRes = await app.request('http://localhost/api/app/status-template', {
      method: 'POST',
      headers,
      body: JSON.stringify({ key: 'qa', name: 'QA', category: 'started' }),
    });
    expect(createRes.status).toBe(201);
    const created = statusSchema.parse(await createRes.json());
    expect(created.position).toBe(5);

    // Duplicate key -> 409
    const dupRes = await app.request('http://localhost/api/app/status-template', {
      method: 'POST',
      headers,
      body: JSON.stringify({ key: 'qa', name: 'QA 2', category: 'started' }),
    });
    expect(dupRes.status).toBe(409);
    expect(apiErrorSchema.parse(await dupRes.json()).error.code).toBe('conflict');

    // PATCH -> 200 and live-inherited by project
    const patchRes = await app.request('http://localhost/api/app/status-template/todo', {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ name: 'Up Next' }),
    });
    expect(patchRes.status).toBe(200);
    expect(statusSchema.parse(await patchRes.json()).name).toBe('Up Next');

    const projStatusesRes = await app.request(
      `http://localhost/api/v1/projects/${project.id}/statuses`,
      { headers: { cookie } },
    );
    expect(projStatusesRes.status).toBe(200);
    const projStatuses = statusListResponseSchema.parse(await projStatusesRes.json()).statuses;
    expect(projStatuses.find((s) => s.key === 'todo')?.name).toBe('Up Next');

    // PATCH rejecting immutable key -> 400
    const immutableKeyRes = await app.request('http://localhost/api/app/status-template/qa', {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ key: 'qa_renamed', name: 'QA Renamed' }),
    });
    expect(immutableKeyRes.status).toBe(400);
    expect(apiErrorSchema.parse(await immutableKeyRes.json()).error.code).toBe('validation_error');

    // POST /reorder -> 200
    const reorderRes = await app.request('http://localhost/api/app/status-template/reorder', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        statuses: ['todo', 'backlog', 'in_progress', created.id, 'done', 'cancelled'],
      }),
    });
    expect(reorderRes.status).toBe(200);
    expect(
      statusListResponseSchema.parse(await reorderRes.json()).statuses.map((s) => s.key),
    ).toEqual(['todo', 'backlog', 'in_progress', 'qa', 'done', 'cancelled']);

    // DELETE missing reassignTo -> 400
    const missingReassignRes = await app.request('http://localhost/api/app/status-template/qa', {
      method: 'DELETE',
      headers,
    });
    expect(missingReassignRes.status).toBe(400);
    expect(apiErrorSchema.parse(await missingReassignRes.json()).error.code).toBe(
      'validation_error',
    );

    // DELETE last done -> 422
    const invariantRes = await app.request(
      'http://localhost/api/app/status-template/done?reassignTo=todo',
      {
        method: 'DELETE',
        headers,
      },
    );
    expect(invariantRes.status).toBe(422);
    expect(apiErrorSchema.parse(await invariantRes.json()).error.code).toBe(
      'invalid_status_invariant',
    );

    // DELETE valid -> 204
    const deleteRes = await app.request(
      'http://localhost/api/app/status-template/qa?reassignTo=in_progress',
      {
        method: 'DELETE',
        headers,
      },
    );
    expect(deleteRes.status).toBe(204);

    const afterDeleteRes = await app.request('http://localhost/api/app/status-template', {
      headers: { cookie },
    });
    expect(
      statusListResponseSchema.parse(await afterDeleteRes.json()).statuses.map((s) => s.key),
    ).toEqual(['todo', 'backlog', 'in_progress', 'done', 'cancelled']);
  });

  it('enforces cross-user isolation over HTTP', async () => {
    const ownerEmail = 'http-template-iso-owner@example.com';
    const otherEmail = 'http-template-iso-other@example.com';
    const owner = await createSignedInCookie(db, ownerEmail);
    const other = await createSignedInCookie(db, otherEmail);
    await upgradeToPro(ownerEmail);
    await upgradeToPro(otherEmail);

    const ownerListRes = await owner.app.request('http://localhost/api/app/status-template', {
      headers: { cookie: owner.cookie },
    });
    const ownerBacklogId = statusListResponseSchema
      .parse(await ownerListRes.json())
      .statuses.find((s) => s.key === 'backlog')!.id;

    const patchRes = await other.app.request(
      `http://localhost/api/app/status-template/${ownerBacklogId}`,
      {
        method: 'PATCH',
        headers: {
          cookie: other.cookie,
          origin: 'http://localhost',
          'content-type': 'application/json',
        },
        body: JSON.stringify({ name: 'Stolen' }),
      },
    );
    expect(patchRes.status).toBe(404);
  });
});
