import { resolve } from 'node:path';
import { NetlifyDB } from '@netlify/database-dev';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { apiErrorSchema } from '../../../shared/errors.js';
import { projectListResponseSchema, projectSchema } from '../../../shared/projects.js';
import { createDb, type AppDb } from '../../db/client.js';
import { projects } from '../../db/schema.js';
import { createSignedInCookie, TEST_SECRET } from '../../testing/auth.js';
import { createApp } from '../app.js';

const migrationsDir = resolve(process.cwd(), 'netlify/database/migrations');

describe('HTTP /api/v1/projects', () => {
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

  it('requires authentication and same-origin on /api/v1/projects', async () => {
    const app = createApp({ db, env: 'development', auth: { secret: TEST_SECRET } });

    const unauth = await app.request('http://localhost/api/v1/projects');
    expect(unauth.status).toBe(401);
    expect(apiErrorSchema.parse(await unauth.json())).toEqual({
      error: { code: 'unauthenticated', message: 'Authentication required' },
    });

    const csrf = await app.request('http://localhost/api/v1/projects', {
      method: 'POST',
      headers: {
        origin: 'https://evil.example.com',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ key: 'WEB', name: 'Web' }),
    });
    expect(csrf.status).toBe(403);
    expect(apiErrorSchema.parse(await csrf.json())).toEqual({
      error: { code: 'csrf_failed', message: 'Cross-origin request rejected' },
    });
  });

  it('handles create, list, get, patch, archive, unarchive, delete, and validation/limit errors', async () => {
    const { app, cookie } = await createSignedInCookie(db, 'http-projects@example.com');
    const authHeaders = {
      cookie,
      origin: 'http://localhost',
      'content-type': 'application/json',
    };

    // POST create -> 201
    const createRes = await app.request('http://localhost/api/v1/projects', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ key: 'web', name: 'Website', description: 'Initial' }),
    });
    expect(createRes.status).toBe(201);
    const createdBody = (await createRes.json()) as Record<string, unknown>;
    const created = projectSchema.parse(createdBody);
    expect(created).toMatchObject({
      key: 'WEB',
      name: 'Website',
      description: 'Initial',
      archivedAt: null,
      lockedAt: null,
      statusesCustomizedAt: null,
    });
    expect('itemSeq' in createdBody).toBe(false);

    // Duplicate key -> 409 conflict
    const dupRes = await app.request('http://localhost/api/v1/projects', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ key: 'WEB', name: 'Dup' }),
    });
    expect(dupRes.status).toBe(409);
    expect(apiErrorSchema.parse(await dupRes.json()).error.code).toBe('conflict');

    // Invalid body -> 400 validation_error
    const badCreateRes = await app.request('http://localhost/api/v1/projects', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ key: '1bad', name: '' }),
    });
    expect(badCreateRes.status).toBe(400);
    const badCreateErr = apiErrorSchema.parse(await badCreateRes.json());
    expect(badCreateErr.error.code).toBe('validation_error');
    expect(badCreateErr.error.issues?.length).toBeGreaterThanOrEqual(1);

    // GET /:project by UUID and lowercase key
    const byIdRes = await app.request(`http://localhost/api/v1/projects/${created.id}`, {
      headers: { cookie },
    });
    expect(byIdRes.status).toBe(200);
    expect(projectSchema.parse(await byIdRes.json()).id).toBe(created.id);

    const byKeyRes = await app.request('http://localhost/api/v1/projects/web', {
      headers: { cookie },
    });
    expect(byKeyRes.status).toBe(200);
    expect(projectSchema.parse(await byKeyRes.json()).id).toBe(created.id);

    // Invalid UUID-like string -> 404 (not 500)
    const invalidIdRes = await app.request(
      'http://localhost/api/v1/projects/550e8400-e29b-41d4-a716-44665544000z',
      { headers: { cookie } },
    );
    expect(invalidIdRes.status).toBe(404);
    expect(apiErrorSchema.parse(await invalidIdRes.json()).error.code).toBe('not_found');

    // PATCH /:project -> 200; rejects key -> 400; rejects empty -> 400
    const patchRes = await app.request('http://localhost/api/v1/projects/WEB', {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ name: 'Renamed Site' }),
    });
    expect(patchRes.status).toBe(200);
    expect(projectSchema.parse(await patchRes.json()).name).toBe('Renamed Site');

    const patchKeyRes = await app.request('http://localhost/api/v1/projects/WEB', {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ key: 'NEW', name: 'Renamed' }),
    });
    expect(patchKeyRes.status).toBe(400);
    expect(apiErrorSchema.parse(await patchKeyRes.json()).error.code).toBe('validation_error');

    const patchEmptyRes = await app.request('http://localhost/api/v1/projects/WEB', {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({}),
    });
    expect(patchEmptyRes.status).toBe(400);

    // Archive and list filters
    const archiveRes = await app.request(`http://localhost/api/v1/projects/${created.id}/archive`, {
      method: 'POST',
      headers: authHeaders,
    });
    expect(archiveRes.status).toBe(200);
    expect(projectSchema.parse(await archiveRes.json()).archivedAt).not.toBeNull();

    const activeRes = await app.request('http://localhost/api/v1/projects', {
      headers: { cookie },
    });
    expect(activeRes.status).toBe(200);
    expect(projectListResponseSchema.parse(await activeRes.json()).projects).toEqual([]);

    const archivedRes = await app.request('http://localhost/api/v1/projects?archived=archived', {
      headers: { cookie },
    });
    expect(archivedRes.status).toBe(200);
    expect(projectListResponseSchema.parse(await archivedRes.json()).projects).toHaveLength(1);

    const allRes = await app.request('http://localhost/api/v1/projects?archived=all', {
      headers: { cookie },
    });
    expect(allRes.status).toBe(200);
    expect(projectListResponseSchema.parse(await allRes.json()).projects).toHaveLength(1);

    const badQueryRes = await app.request('http://localhost/api/v1/projects?archived=invalid', {
      headers: { cookie },
    });
    expect(badQueryRes.status).toBe(400);

    // Unarchive
    const unarchiveRes = await app.request('http://localhost/api/v1/projects/web/unarchive', {
      method: 'POST',
      headers: authHeaders,
    });
    expect(unarchiveRes.status).toBe(200);
    expect(projectSchema.parse(await unarchiveRes.json()).archivedAt).toBeNull();

    // Free plan maxProjects = 3 (create 2 more, 4th -> 403 plan_required)
    for (const key of ['API', 'CLI']) {
      const r = await app.request('http://localhost/api/v1/projects', {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ key, name: key }),
      });
      expect(r.status).toBe(201);
    }

    const fourthRes = await app.request('http://localhost/api/v1/projects', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ key: 'FOUR', name: 'Fourth' }),
    });
    expect(fourthRes.status).toBe(403);
    expect(apiErrorSchema.parse(await fourthRes.json())).toEqual({
      error: {
        code: 'plan_required',
        message: 'Plan limit reached for maxProjects.',
        entitlement: 'maxProjects',
      },
    });

    // Locked project rejects PATCH/archive/unarchive with 403 project_locked, allows DELETE -> 204
    await db.update(projects).set({ lockedAt: new Date() }).where(eq(projects.id, created.id));

    const lockedPatch = await app.request(`http://localhost/api/v1/projects/${created.id}`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ name: 'Blocked' }),
    });
    expect(lockedPatch.status).toBe(403);
    expect(apiErrorSchema.parse(await lockedPatch.json()).error.code).toBe('project_locked');

    const delRes = await app.request(`http://localhost/api/v1/projects/${created.id}`, {
      method: 'DELETE',
      headers: authHeaders,
    });
    expect(delRes.status).toBe(204);

    const afterDelRes = await app.request(`http://localhost/api/v1/projects/${created.id}`, {
      headers: { cookie },
    });
    expect(afterDelRes.status).toBe(404);
  });

  it('enforces cross-user isolation over HTTP', async () => {
    const owner = await createSignedInCookie(db, 'http-iso-owner@example.com');
    const other = await createSignedInCookie(db, 'http-iso-other@example.com');

    const createRes = await owner.app.request('http://localhost/api/v1/projects', {
      method: 'POST',
      headers: {
        cookie: owner.cookie,
        origin: 'http://localhost',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ key: 'OWN', name: 'Owner Project' }),
    });
    expect(createRes.status).toBe(201);
    const created = projectSchema.parse(await createRes.json());

    const otherGet = await other.app.request(`http://localhost/api/v1/projects/${created.id}`, {
      headers: { cookie: other.cookie },
    });
    expect(otherGet.status).toBe(404);

    const otherDelete = await other.app.request('http://localhost/api/v1/projects/OWN', {
      method: 'DELETE',
      headers: { cookie: other.cookie, origin: 'http://localhost' },
    });
    expect(otherDelete.status).toBe(404);
  });
});
