import { resolve } from 'node:path';
import { NetlifyDB } from '@netlify/database-dev';
import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { projectSchema } from '../../shared/projects.js';
import { createDb, type AppDb } from '../db/client.js';
import { billingAccounts, itemEvents, items, projects, statuses, user } from '../db/schema.js';
import { DomainError } from '../errors.js';
import { ensureAccountDefaults } from './account-defaults.js';
import {
  archiveProject,
  createProject,
  deleteProject,
  getProject,
  listProjects,
  serializeProject,
  unarchiveProject,
  updateProject,
} from './projects.js';

const migrationsDir = resolve(process.cwd(), 'netlify/database/migrations');

const expectDomainError = async (
  promise: Promise<unknown>,
  code: string,
  status: number,
  details?: Record<string, unknown>,
) => {
  try {
    await promise;
    expect.unreachable(`Expected DomainError(${code}, ${status})`);
  } catch (err) {
    expect(err).toBeInstanceOf(DomainError);
    const domainErr = err as DomainError;
    expect(domainErr.code).toBe(code);
    expect(domainErr.status).toBe(status);
    if (details) {
      expect(domainErr.details).toMatchObject(details);
    }
  }
};

describe('projects service', () => {
  let netlifyDb: NetlifyDB;
  let db: AppDb;

  const seedUser = async (id: string, email: string) => {
    await db.insert(user).values({
      id,
      name: 'Test User',
      email,
      emailVerified: true,
    });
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

  it('supports full CRUD, key normalization, listing filters, serialization, and item_events', async () => {
    const userId = 'proj-crud-user';
    await seedUser(userId, 'proj-crud@example.com');

    const created = await createProject(db, userId, {
      key: ' web ',
      name: '  Website  ',
      description: 'Public site',
    });

    expect(created.key).toBe('WEB');
    expect(created.name).toBe('Website');
    expect(created.description).toBe('Public site');
    expect(created.archivedAt).toBeNull();
    expect(created.lockedAt).toBeNull();

    const serialized = serializeProject(created);
    expect(projectSchema.parse(serialized)).toEqual(serialized);
    expect('itemSeq' in serialized).toBe(false);

    expect((await getProject(db, userId, created.id)).id).toBe(created.id);
    expect((await getProject(db, userId, 'web')).id).toBe(created.id);
    expect((await getProject(db, userId, 'WEB')).id).toBe(created.id);

    const updated = await updateProject(db, userId, 'web', {
      name: 'Marketing Site',
      description: 'Updated description',
    });
    expect(updated.name).toBe('Marketing Site');
    expect(updated.description).toBe('Updated description');
    expect(updated.updatedAt.getTime()).toBeGreaterThanOrEqual(created.updatedAt.getTime());

    const second = await createProject(db, userId, {
      key: 'API',
      name: 'API Service',
    });
    expect(second.description).toBe('');

    const archived = await archiveProject(db, userId, created.id);
    expect(archived.archivedAt).toBeInstanceOf(Date);
    expect(serializeProject(archived).archivedAt).toBe(archived.archivedAt?.toISOString());

    const activeList = await listProjects(db, userId);
    expect(activeList.map((p) => p.key)).toEqual(['API']);

    const archivedList = await listProjects(db, userId, { archived: 'archived' });
    expect(archivedList.map((p) => p.key)).toEqual(['WEB']);

    const allList = await listProjects(db, userId, { archived: 'all' });
    expect(allList.map((p) => p.key).sort()).toEqual(['API', 'WEB']);

    const unarchived = await unarchiveProject(db, userId, 'WEB');
    expect(unarchived.archivedAt).toBeNull();

    const events = await db
      .select()
      .from(itemEvents)
      .where(eq(itemEvents.projectId, created.id))
      .orderBy(asc(itemEvents.createdAt));

    expect(events.map((e) => ({ type: e.type, payload: e.payload }))).toEqual([
      { type: 'project.created', payload: { key: 'WEB', name: 'Website' } },
      {
        type: 'project.updated',
        payload: { name: 'Marketing Site', description: 'Updated description' },
      },
      { type: 'project.updated', payload: { archived: true } },
      { type: 'project.updated', payload: { archived: false } },
    ]);
  });

  it('validates keys, enforces key immutability and per-user uniqueness', async () => {
    const userA = 'proj-uniq-a';
    const userB = 'proj-uniq-b';
    await seedUser(userA, 'proj-uniq-a@example.com');
    await seedUser(userB, 'proj-uniq-b@example.com');

    await expectDomainError(
      createProject(db, userA, { key: '1BAD', name: 'Bad' }),
      'validation_error',
      400,
    );
    await expectDomainError(
      createProject(db, userA, { key: 'A', name: 'Too Short' }),
      'validation_error',
      400,
    );

    const created = await createProject(db, userA, { key: 'CORE', name: 'Core' });

    await expectDomainError(
      createProject(db, userA, { key: 'core', name: 'Duplicate' }),
      'conflict',
      409,
    );

    // Another user can use the same key.
    const otherUserProject = await createProject(db, userB, { key: 'CORE', name: 'Other Core' });
    expect(otherUserProject.key).toBe('CORE');

    // Keys are immutable and empty updates are rejected.
    await expectDomainError(
      updateProject(db, userA, created.id, {
        name: 'Renamed',
        key: 'NEW',
      } as unknown as Parameters<typeof updateProject>[3]),
      'validation_error',
      400,
    );
    await expectDomainError(updateProject(db, userA, created.id, {}), 'validation_error', 400);
  });

  it('enforces maxProjects including archived projects on Free and allows unlimited on Pro', async () => {
    const freeUser = 'proj-limit-free';
    const proUser = 'proj-limit-pro';
    await seedUser(freeUser, 'proj-limit-free@example.com');
    await seedUser(proUser, 'proj-limit-pro@example.com');

    const p1 = await createProject(db, freeUser, { key: 'P1', name: 'One' });
    await createProject(db, freeUser, { key: 'P2', name: 'Two' });
    await createProject(db, freeUser, { key: 'P3', name: 'Three' });
    await archiveProject(db, freeUser, p1.id);

    await expectDomainError(
      createProject(db, freeUser, { key: 'P4', name: 'Four' }),
      'plan_required',
      403,
      { entitlement: 'maxProjects' },
    );

    await ensureAccountDefaults(db, proUser);
    await db
      .update(billingAccounts)
      .set({ plan: 'pro' })
      .where(eq(billingAccounts.userId, proUser));

    for (let i = 1; i <= 4; i += 1) {
      await createProject(db, proUser, { key: `PR${i}`, name: `Pro ${i}` });
    }
    const proProjects = await listProjects(db, proUser, { archived: 'all' });
    expect(proProjects).toHaveLength(4);
  });

  it('blocks update, archive, and unarchive when locked, but allows delete', async () => {
    const userId = 'proj-locked-user';
    await seedUser(userId, 'proj-locked@example.com');

    const created = await createProject(db, userId, { key: 'LOCK', name: 'Locked' });
    const now = new Date();
    await db
      .update(projects)
      .set({ lockedAt: now, statusesCustomizedAt: now })
      .where(eq(projects.id, created.id));

    const fetched = await getProject(db, userId, created.id);
    const serialized = serializeProject(fetched);
    expect(serialized.lockedAt).toBe(now.toISOString());
    expect(serialized.statusesCustomizedAt).toBe(now.toISOString());

    await expectDomainError(
      updateProject(db, userId, created.id, { name: 'Blocked' }),
      'project_locked',
      403,
    );
    await expectDomainError(archiveProject(db, userId, created.id), 'project_locked', 403);
    await expectDomainError(unarchiveProject(db, userId, created.id), 'project_locked', 403);

    await deleteProject(db, userId, created.id);
    await expectDomainError(getProject(db, userId, created.id), 'not_found', 404);
  });

  it('cascades statuses and items on delete while preserving the project.deleted event', async () => {
    const userId = 'proj-cascade-user';
    await seedUser(userId, 'proj-cascade@example.com');

    const created = await createProject(db, userId, { key: 'DEL', name: 'To Delete' });
    const [projectStatus] = await db
      .insert(statuses)
      .values({
        userId,
        projectId: created.id,
        key: 'todo',
        name: 'Todo',
        category: 'unstarted',
        position: 0,
      })
      .returning();

    await db.insert(items).values({
      projectId: created.id,
      number: 1,
      title: 'Cascaded item',
      statusId: projectStatus!.id,
      rank: 'a0',
    });

    await deleteProject(db, userId, created.id);

    expect(await db.select().from(statuses).where(eq(statuses.projectId, created.id))).toEqual([]);
    expect(await db.select().from(items).where(eq(items.projectId, created.id))).toEqual([]);

    const deletedEvents = await db
      .select()
      .from(itemEvents)
      .where(eq(itemEvents.projectId, created.id));
    expect(deletedEvents.some((e) => e.type === 'project.deleted')).toBe(true);
    const deleteEvent = deletedEvents.find((e) => e.type === 'project.deleted');
    expect(deleteEvent?.payload).toEqual({ key: 'DEL', name: 'To Delete' });
  });

  it('isolates projects across users and returns 404 for invalid UUID-like strings', async () => {
    const ownerId = 'proj-iso-owner';
    const otherId = 'proj-iso-other';
    await seedUser(ownerId, 'proj-iso-owner@example.com');
    await seedUser(otherId, 'proj-iso-other@example.com');

    const created = await createProject(db, ownerId, { key: 'PRIV', name: 'Private' });

    expect(await listProjects(db, otherId, { archived: 'all' })).toEqual([]);
    await expectDomainError(getProject(db, otherId, created.id), 'not_found', 404);
    await expectDomainError(getProject(db, otherId, 'PRIV'), 'not_found', 404);
    await expectDomainError(
      updateProject(db, otherId, created.id, { name: 'Hack' }),
      'not_found',
      404,
    );
    await expectDomainError(archiveProject(db, otherId, created.id), 'not_found', 404);
    await expectDomainError(unarchiveProject(db, otherId, created.id), 'not_found', 404);
    await expectDomainError(deleteProject(db, otherId, created.id), 'not_found', 404);

    // Invalid UUID-like string must return 404 rather than Postgres 22P02 / 500.
    await expectDomainError(
      getProject(db, ownerId, '550e8400-e29b-41d4-a716-44665544000z'),
      'not_found',
      404,
    );
    await expectDomainError(
      getProject(db, ownerId, '550e8400-e29b-41d4-a716-446655440000'),
      'not_found',
      404,
    );
  });
});
