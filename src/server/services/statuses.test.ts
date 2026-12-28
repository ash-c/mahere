import { resolve } from 'node:path';
import { NetlifyDB } from '@netlify/database-dev';
import { and, asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { statusSchema } from '../../shared/statuses.js';
import { createDb, type AppDb } from '../db/client.js';
import { billingAccounts, itemEvents, items, projects, statuses, user } from '../db/schema.js';
import { DomainError } from '../errors.js';
import { ensureAccountDefaults } from './account-defaults.js';
import { createItem, getItem } from './items.js';
import { createProject } from './projects.js';
import {
  assertStatusInvariants,
  createTemplateStatus,
  deleteTemplateStatus,
  listProjectStatuses,
  listTemplateStatuses,
  matchStatus,
  reorderTemplateStatuses,
  resolveStatuses,
  resolveStatusTarget,
  serializeStatus,
  updateTemplateStatus,
} from './statuses.js';

const migrationsDir = resolve(process.cwd(), 'netlify/database/migrations');

const expectDomainError = async (
  fn: () => Promise<unknown> | unknown,
  code: string,
  status: number,
  details?: Record<string, unknown>,
) => {
  try {
    await fn();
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

describe('statuses service', () => {
  let netlifyDb: NetlifyDB;
  let db: AppDb;

  const seedUser = async (id: string, email: string, plan: 'free' | 'pro' = 'free') => {
    await db.insert(user).values({
      id,
      name: 'Test User',
      email,
      emailVerified: true,
    });
    await ensureAccountDefaults(db, id);
    if (plan === 'pro') {
      await db.update(billingAccounts).set({ plan: 'pro' }).where(eq(billingAccounts.userId, id));
    }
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

  it('resolves account template statuses while uncustomised and project statuses when customised', async () => {
    const userId = 'status-resolve-user';
    await seedUser(userId, 'status-resolve@example.com');
    const project = await createProject(db, userId, { key: 'WEB', name: 'Website' });

    const inherited = await listProjectStatuses(db, userId, 'web');
    expect(inherited.map((s) => s.key)).toEqual([
      'backlog',
      'todo',
      'in_progress',
      'done',
      'cancelled',
    ]);
    expect(inherited.every((s) => s.projectId === null)).toBe(true);

    const serialized = inherited.map(serializeStatus);
    for (const s of serialized) {
      expect(statusSchema.parse(s)).toEqual(s);
    }

    // Mark project customised and insert project-owned statuses
    await db.insert(statuses).values([
      {
        userId,
        projectId: project.id,
        key: 'triage',
        name: 'Triage',
        category: 'unstarted',
        position: 0,
      },
      {
        userId,
        projectId: project.id,
        key: 'shipped',
        name: 'Shipped',
        category: 'done',
        position: 1,
      },
    ]);
    const [customProject] = await db
      .update(projects)
      .set({ statusesCustomizedAt: new Date() })
      .where(eq(projects.id, project.id))
      .returning();

    const resolved = await resolveStatuses(db, userId, customProject!);
    expect(resolved.map((s) => s.key)).toEqual(['triage', 'shipped']);
    expect(resolved.every((s) => s.projectId === project.id)).toBe(true);

    const listedById = await listProjectStatuses(db, userId, project.id);
    expect(listedById.map((s) => s.key)).toEqual(['triage', 'shipped']);
  });

  it('resolves status targets by default, key, or id and rejects invalid targets', async () => {
    const userId = 'status-target-user';
    await seedUser(userId, 'status-target@example.com');
    const project = await createProject(db, userId, { key: 'APP', name: 'App' });
    const resolved = await resolveStatuses(db, userId, project);

    const defaultTarget = resolveStatusTarget(resolved, {});
    expect(defaultTarget.key).toBe('backlog');

    const reversed = [...resolved].reverse();
    expect(resolveStatusTarget(reversed, {}).key).toBe('backlog');

    const byKey = resolveStatusTarget(resolved, { statusKey: 'done' });
    expect(byKey.category).toBe('done');

    const byId = resolveStatusTarget(resolved, { statusId: byKey.id });
    expect(byId.key).toBe('done');

    expect(matchStatus(resolved, byKey.id.toUpperCase())?.key).toBe('done');
    expect(matchStatus(resolved, 'done')?.id).toBe(byKey.id);
    expect(matchStatus(resolved, 'missing')).toBeUndefined();

    expect(() => assertStatusInvariants(resolved)).not.toThrow();
    await expectDomainError(
      () => assertStatusInvariants([{ category: 'unstarted' }]),
      'invalid_status_invariant',
      422,
    );
    await expectDomainError(
      () => assertStatusInvariants([{ category: 'done' }]),
      'invalid_status_invariant',
      422,
    );

    await expectDomainError(
      () => resolveStatusTarget(resolved, { statusKey: 'done', statusId: byKey.id }),
      'validation_error',
      400,
      {
        issues: [{ path: 'statusKey', message: 'Provide either statusKey or statusId, not both' }],
      },
    );

    await expectDomainError(
      () => resolveStatusTarget(resolved, { statusKey: 'nope' }),
      'validation_error',
      400,
      { issues: [{ path: 'statusKey', message: 'Status not found in project' }] },
    );

    await expectDomainError(
      () => resolveStatusTarget(resolved, { statusId: 'not-in-set' }),
      'validation_error',
      400,
      { issues: [{ path: 'statusId', message: 'Status not found in project' }] },
    );

    await expectDomainError(() => resolveStatusTarget([], {}), 'invalid_status_invariant', 422);
  });

  it('blocks template writes on Free tier with 403 customStatuses while allowing reads', async () => {
    const userId = 'status-free-user';
    await seedUser(userId, 'status-free@example.com', 'free');

    const list = await listTemplateStatuses(db, userId);
    expect(list.map((s) => s.key)).toEqual(['backlog', 'todo', 'in_progress', 'done', 'cancelled']);

    await expectDomainError(
      () =>
        createTemplateStatus(db, userId, {
          key: 'review',
          name: 'In Review',
          category: 'started',
        }),
      'plan_required',
      403,
      { entitlement: 'customStatuses' },
    );

    await expectDomainError(
      () => updateTemplateStatus(db, userId, 'todo', { name: 'Ready' }),
      'plan_required',
      403,
      { entitlement: 'customStatuses' },
    );

    await expectDomainError(
      () =>
        reorderTemplateStatuses(db, userId, {
          statuses: ['todo', 'backlog', 'in_progress', 'done', 'cancelled'],
        }),
      'plan_required',
      403,
      { entitlement: 'customStatuses' },
    );

    await expectDomainError(
      () => deleteTemplateStatus(db, userId, 'backlog', { reassignTo: 'todo' }),
      'plan_required',
      403,
      { entitlement: 'customStatuses' },
    );
  });

  it('propagates template renames live to inheriting projects and their items', async () => {
    const userId = 'status-live-inherit-user';
    await seedUser(userId, 'status-live-inherit@example.com', 'pro');

    const project = await createProject(db, userId, { key: 'LIVE', name: 'Live Inherit' });
    const item = await createItem(db, userId, project.id, {
      title: 'Check live rename',
      statusKey: 'todo',
    });
    expect(item.status.name).toBe('Todo');

    const updated = await updateTemplateStatus(db, userId, 'todo', { name: 'Ready to Start' });
    expect(updated.name).toBe('Ready to Start');

    const resolved = await resolveStatuses(db, userId, project);
    expect(resolved.find((s) => s.key === 'todo')?.name).toBe('Ready to Start');

    const reloadedItem = await getItem(db, userId, item.item.id);
    expect(reloadedItem.status.name).toBe('Ready to Start');
  });

  it('supports Pro template create, update, reorder, and validation/conflict errors', async () => {
    const userId = 'status-pro-crud-user';
    await seedUser(userId, 'status-pro-crud@example.com', 'pro');

    // Create appends at max+1
    const created = await createTemplateStatus(db, userId, {
      key: 'in_review',
      name: 'In Review',
      category: 'started',
    });
    expect(created.position).toBe(5);
    expect(created.projectId).toBeNull();

    // Duplicate key -> 409 conflict
    await expectDomainError(
      () =>
        createTemplateStatus(db, userId, {
          key: 'in_review',
          name: 'Duplicate Review',
          category: 'started',
        }),
      'conflict',
      409,
    );

    // Invalid key -> 400 validation_error
    await expectDomainError(
      () =>
        createTemplateStatus(db, userId, {
          key: 'Invalid-Key',
          name: 'Bad',
          category: 'started',
        }),
      'validation_error',
      400,
    );

    // Update by UUID
    const renamed = await updateTemplateStatus(db, userId, created.id, {
      name: 'Code Review',
      category: 'done',
    });
    expect(renamed.name).toBe('Code Review');
    expect(renamed.category).toBe('done');

    // Immutable key rejected by .strict()
    await expectDomainError(
      () =>
        updateTemplateStatus(db, userId, created.id, {
          name: 'Nope',
          key: 'changed',
        } as unknown as { name: string }),
      'validation_error',
      400,
    );

    // Empty update rejected
    await expectDomainError(
      () => updateTemplateStatus(db, userId, created.id, {}),
      'validation_error',
      400,
    );

    // Missing status -> 404
    await expectDomainError(
      () => updateTemplateStatus(db, userId, 'nonexistent', { name: 'Missing' }),
      'not_found',
      404,
    );

    // Reorder accepting mixed UUID and keys
    const reordered = await reorderTemplateStatuses(db, userId, {
      statuses: [created.id, 'backlog', 'todo', 'in_progress', 'done', 'cancelled'],
    });
    expect(reordered.map((s) => [s.key, s.position])).toEqual([
      ['in_review', 0],
      ['backlog', 1],
      ['todo', 2],
      ['in_progress', 3],
      ['done', 4],
      ['cancelled', 5],
    ]);

    // Reorder validation: missing, extra/unknown, and duplicate (including id + key of same row)
    await expectDomainError(
      () => reorderTemplateStatuses(db, userId, { statuses: ['backlog', 'todo'] }),
      'validation_error',
      400,
    );
    await expectDomainError(
      () =>
        reorderTemplateStatuses(db, userId, {
          statuses: ['in_review', 'backlog', 'todo', 'in_progress', 'done', 'cancelled', 'extra'],
        }),
      'validation_error',
      400,
    );
    await expectDomainError(
      () =>
        reorderTemplateStatuses(db, userId, {
          statuses: [created.id, 'in_review', 'backlog', 'todo', 'in_progress', 'done'],
        }),
      'validation_error',
      400,
    );

    // Verify events emitted with projectId: null
    const events = await db
      .select()
      .from(itemEvents)
      .where(eq(itemEvents.userId, userId))
      .orderBy(asc(itemEvents.createdAt));

    expect(events.map((e) => e.type)).toEqual([
      'status.created',
      'status.updated',
      'status.reordered',
    ]);
    expect(events.every((e) => e.projectId === null)).toBe(true);
    expect(events[2]?.payload).toEqual({
      keys: ['in_review', 'backlog', 'todo', 'in_progress', 'done', 'cancelled'],
    });
  });

  it('enforces unstarted and done invariants on update and delete, rolling back failed deletes', async () => {
    const userId = 'status-invariants-user';
    await seedUser(userId, 'status-invariants@example.com', 'pro');

    const project = await createProject(db, userId, { key: 'INV', name: 'Invariants' });
    const doneItem = await createItem(db, userId, project.id, {
      title: 'Already done',
      statusKey: 'done',
    });
    expect(doneItem.item.completedAt).not.toBeNull();

    // Recategorising last unstarted -> 422
    await expectDomainError(
      () => updateTemplateStatus(db, userId, 'todo', { category: 'started' }),
      'invalid_status_invariant',
      422,
    );

    // Recategorising last done -> 422
    await expectDomainError(
      () => updateTemplateStatus(db, userId, 'done', { category: 'started' }),
      'invalid_status_invariant',
      422,
    );

    // Deleting last unstarted -> 422
    await expectDomainError(
      () => deleteTemplateStatus(db, userId, 'todo', { reassignTo: 'backlog' }),
      'invalid_status_invariant',
      422,
    );

    // Deleting last done -> 422 and item is untouched (rollback)
    await expectDomainError(
      () => deleteTemplateStatus(db, userId, 'done', { reassignTo: 'todo' }),
      'invalid_status_invariant',
      422,
    );

    const reloaded = await getItem(db, userId, doneItem.item.id);
    expect(reloaded.status.key).toBe('done');
    expect(reloaded.item.completedAt).toEqual(doneItem.item.completedAt);

    const deleteEvents = await db
      .select()
      .from(itemEvents)
      .where(and(eq(itemEvents.userId, userId), eq(itemEvents.type, 'status.deleted')));
    expect(deleteEvents).toHaveLength(0);
  });

  it('deletes a template status with reassignment across inheriting and locked projects while leaving customised projects untouched', async () => {
    const userId = 'status-delete-reassign-user';
    await seedUser(userId, 'status-delete-reassign@example.com', 'pro');

    // Create 2 inheriting projects (one locked) + 1 customised project
    const inheritingA = await createProject(db, userId, { key: 'INHA', name: 'Inheriting A' });
    const inheritingLocked = await createProject(db, userId, {
      key: 'INHB',
      name: 'Inheriting Locked',
    });
    const customProject = await createProject(db, userId, { key: 'CUST', name: 'Customised' });

    // Seed customised project manually with project-owned statuses + statuses_customized_at
    const [customBacklog, customTodo, customDone] = await db
      .insert(statuses)
      .values([
        {
          userId,
          projectId: customProject.id,
          key: 'backlog',
          name: 'Custom Backlog',
          category: 'backlog',
          position: 0,
        },
        {
          userId,
          projectId: customProject.id,
          key: 'todo',
          name: 'Custom Todo',
          category: 'unstarted',
          position: 1,
        },
        {
          userId,
          projectId: customProject.id,
          key: 'done',
          name: 'Custom Done',
          category: 'done',
          position: 2,
        },
      ])
      .returning();

    await db
      .update(projects)
      .set({ statusesCustomizedAt: new Date() })
      .where(eq(projects.id, customProject.id));

    // Create items in backlog across all three projects
    const itemA = await createItem(db, userId, inheritingA.id, {
      title: 'Item A',
      statusKey: 'backlog',
    });
    const itemLocked = await createItem(db, userId, inheritingLocked.id, {
      title: 'Item Locked',
      statusKey: 'backlog',
    });
    const itemCustom = await createItem(db, userId, customProject.id, {
      title: 'Item Custom',
      statusKey: 'backlog',
    });
    expect(itemCustom.status.id).toBe(customBacklog!.id);
    expect(customTodo).toBeDefined();
    expect(customDone).toBeDefined();

    // Lock the second inheriting project
    await db
      .update(projects)
      .set({ lockedAt: new Date() })
      .where(eq(projects.id, inheritingLocked.id));

    // Invalid delete inputs: missing, unknown, self reassignTo, unknown target
    await expectDomainError(
      () => deleteTemplateStatus(db, userId, 'backlog', { reassignTo: '' }),
      'validation_error',
      400,
    );
    await expectDomainError(
      () => deleteTemplateStatus(db, userId, 'backlog', { reassignTo: 'does_not_exist' }),
      'validation_error',
      400,
    );
    await expectDomainError(
      () => deleteTemplateStatus(db, userId, 'backlog', { reassignTo: 'backlog' }),
      'validation_error',
      400,
    );
    await expectDomainError(
      () => deleteTemplateStatus(db, userId, 'missing_status', { reassignTo: 'todo' }),
      'not_found',
      404,
    );

    // Delete template 'backlog' reassigning to 'done' -> crosses into done, so completedAt is set
    await deleteTemplateStatus(db, userId, 'backlog', { reassignTo: 'done' });

    // Both inheriting projects' items moved to 'done' with completedAt set
    const reloadedA = await getItem(db, userId, itemA.item.id);
    expect(reloadedA.status.key).toBe('done');
    expect(reloadedA.item.completedAt).not.toBeNull();

    const reloadedLocked = await getItem(db, userId, itemLocked.item.id);
    expect(reloadedLocked.status.key).toBe('done');
    expect(reloadedLocked.item.completedAt).not.toBeNull();

    // Customised project's item is untouched
    const reloadedCustom = await getItem(db, userId, itemCustom.item.id);
    expect(reloadedCustom.status.id).toBe(customBacklog!.id);
    expect(reloadedCustom.status.name).toBe('Custom Backlog');
    expect(reloadedCustom.item.completedAt).toBeNull();

    // Template positions are compacted 0..n-1 and backlog is gone
    const remaining = await listTemplateStatuses(db, userId);
    expect(remaining.map((s) => [s.key, s.position])).toEqual([
      ['todo', 0],
      ['in_progress', 1],
      ['done', 2],
      ['cancelled', 3],
    ]);

    // status.deleted event recorded with reassignedItems = 2 and projectId = null
    const deletedEvents = await db
      .select()
      .from(itemEvents)
      .where(and(eq(itemEvents.userId, userId), eq(itemEvents.type, 'status.deleted')));
    expect(deletedEvents).toHaveLength(1);
    expect(deletedEvents[0]?.projectId).toBeNull();
    expect(deletedEvents[0]?.payload).toEqual({
      key: 'backlog',
      reassignTo: 'done',
      reassignedItems: 2,
    });

    // Now add a second 'done' status ('shipped') and delete 'done' reassigning to 'todo' -> clears completedAt
    await createTemplateStatus(db, userId, {
      key: 'shipped',
      name: 'Shipped',
      category: 'done',
    });
    // Also confirms createTemplateStatus (which calls lockAccount -> ensureAccountDefaults) did NOT resurrect 'backlog'
    const beforeDeleteDone = await listTemplateStatuses(db, userId);
    expect(beforeDeleteDone.some((s) => s.key === 'backlog')).toBe(false);

    await deleteTemplateStatus(db, userId, 'done', { reassignTo: 'todo' });

    const [afterClearA] = await db.select().from(items).where(eq(items.id, itemA.item.id));
    expect(afterClearA?.completedAt).toBeNull();
    const [afterClearLocked] = await db
      .select()
      .from(items)
      .where(eq(items.id, itemLocked.item.id));
    expect(afterClearLocked?.completedAt).toBeNull();
  });

  it('enforces cross-user isolation on listProjectStatuses and template operations', async () => {
    const ownerId = 'status-iso-owner';
    const otherId = 'status-iso-other';
    await seedUser(ownerId, 'status-iso-owner@example.com', 'pro');
    await seedUser(otherId, 'status-iso-other@example.com', 'pro');

    const project = await createProject(db, ownerId, { key: 'ISO', name: 'Isolated' });

    await expectDomainError(() => listProjectStatuses(db, otherId, project.id), 'not_found', 404);
    await expectDomainError(() => listProjectStatuses(db, otherId, 'ISO'), 'not_found', 404);

    const ownerTemplates = await listTemplateStatuses(db, ownerId);
    const ownerBacklog = ownerTemplates.find((s) => s.key === 'backlog')!;

    await expectDomainError(
      () => updateTemplateStatus(db, otherId, ownerBacklog.id, { name: 'Hijacked' }),
      'not_found',
      404,
    );
    await expectDomainError(
      () => deleteTemplateStatus(db, otherId, ownerBacklog.id, { reassignTo: 'todo' }),
      'not_found',
      404,
    );
  });
});
