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
import { createProject, getProject } from './projects.js';
import {
  assertStatusInvariants,
  createProjectStatus,
  createTemplateStatus,
  deleteProjectStatus,
  deleteTemplateStatus,
  listProjectStatuses,
  listTemplateStatuses,
  matchStatus,
  reorderProjectStatuses,
  reorderTemplateStatuses,
  resolveStatuses,
  resolveStatusTarget,
  serializeStatus,
  updateProjectStatus,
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

    await expectDomainError(
      () =>
        createProjectStatus(db, otherId, project.id, {
          key: 'hijack',
          name: 'Hijack',
          category: 'started',
        }),
      'not_found',
      404,
    );
    await expectDomainError(
      () => updateProjectStatus(db, otherId, 'ISO', 'todo', { name: 'Hijack' }),
      'not_found',
      404,
    );
    await expectDomainError(
      () =>
        reorderProjectStatuses(db, otherId, project.id, {
          statuses: ['backlog', 'todo', 'in_progress', 'done', 'cancelled'],
        }),
      'not_found',
      404,
    );
    await expectDomainError(
      () => deleteProjectStatus(db, otherId, project.id, 'backlog', { reassignTo: 'todo' }),
      'not_found',
      404,
    );
  });

  it('copies template statuses on first project write, remaps items, emits events, and isolates from later template edits', async () => {
    const userId = 'status-cow-user';
    await seedUser(userId, 'status-cow@example.com', 'pro');

    const project = await createProject(db, userId, { key: 'COW', name: 'Copy On Write' });
    const sibling = await createProject(db, userId, { key: 'SIB', name: 'Sibling Inheriting' });
    expect(project.statusesCustomizedAt).toBeNull();

    const templateBefore = await listTemplateStatuses(db, userId);
    const tplTodo = templateBefore.find((s) => s.key === 'todo')!;
    const tplDone = templateBefore.find((s) => s.key === 'done')!;

    const itemTodo = await createItem(db, userId, project.id, {
      title: 'Todo item',
      statusKey: 'todo',
    });
    const itemDone = await createItem(db, userId, project.id, {
      title: 'Done item',
      statusKey: 'done',
    });
    expect(itemTodo.status.id).toBe(tplTodo.id);
    expect(itemDone.status.id).toBe(tplDone.id);

    // First write triggers copy-on-write
    const created = await createProjectStatus(db, userId, 'cow', {
      key: 'in_review',
      name: 'In Review',
      category: 'started',
    });
    expect(created.projectId).toBe(project.id);
    expect(created.position).toBe(5);

    // Project is now customised with new status IDs keeping the same keys
    const updatedProject = await getProject(db, userId, project.id);
    expect(updatedProject.statusesCustomizedAt).not.toBeNull();

    const projectStatuses = await listProjectStatuses(db, userId, project.id);
    expect(projectStatuses.map((s) => s.key)).toEqual([
      'backlog',
      'todo',
      'in_progress',
      'done',
      'cancelled',
      'in_review',
    ]);
    expect(projectStatuses.every((s) => s.projectId === project.id)).toBe(true);

    const newTodo = projectStatuses.find((s) => s.key === 'todo')!;
    const newDone = projectStatuses.find((s) => s.key === 'done')!;
    expect(newTodo.id).not.toBe(tplTodo.id);
    expect(newDone.id).not.toBe(tplDone.id);

    // Items were remapped to the new project-owned status IDs
    const reloadedTodo = await getItem(db, userId, itemTodo.item.id);
    const reloadedDone = await getItem(db, userId, itemDone.item.id);
    expect(reloadedTodo.status.id).toBe(newTodo.id);
    expect(reloadedDone.status.id).toBe(newDone.id);

    // Account template is untouched
    const templateAfter = await listTemplateStatuses(db, userId);
    expect(templateAfter.map((s) => s.key)).toEqual([
      'backlog',
      'todo',
      'in_progress',
      'done',
      'cancelled',
    ]);

    // Events emitted: project.statuses_customized then status.created with projectId
    const cowEvents = await db
      .select()
      .from(itemEvents)
      .where(and(eq(itemEvents.userId, userId), eq(itemEvents.projectId, project.id)))
      .orderBy(asc(itemEvents.createdAt));
    expect(cowEvents.map((e) => e.type)).toEqual([
      'project.created',
      'item.created',
      'item.created',
      'project.statuses_customized',
      'status.created',
    ]);
    expect(cowEvents[3]?.payload).toEqual({ copied: 5 });
    expect(cowEvents[4]?.payload).toEqual({
      key: 'in_review',
      name: 'In Review',
      category: 'started',
      position: 5,
    });

    // Later template edit affects inheriting sibling, NOT customised project
    await updateTemplateStatus(db, userId, 'todo', { name: 'Template Todo Renamed' });
    const siblingStatuses = await listProjectStatuses(db, userId, sibling.id);
    expect(siblingStatuses.find((s) => s.key === 'todo')?.name).toBe('Template Todo Renamed');
    const customStatusesAfterTplEdit = await listProjectStatuses(db, userId, project.id);
    expect(customStatusesAfterTplEdit.find((s) => s.key === 'todo')?.name).toBe('Todo');

    // Second write on already-customised project does not emit project.statuses_customized again
    await updateProjectStatus(db, userId, project.id, 'in_review', { name: 'Code Review' });
    const customizedEvents = await db
      .select()
      .from(itemEvents)
      .where(
        and(
          eq(itemEvents.userId, userId),
          eq(itemEvents.projectId, project.id),
          eq(itemEvents.type, 'project.statuses_customized'),
        ),
      );
    expect(customizedEvents).toHaveLength(1);
  });

  it('translates stale template IDs on PATCH and DELETE reassignTo', async () => {
    const userId = 'status-stale-id-user';
    await seedUser(userId, 'status-stale-id@example.com', 'pro');

    const tpl = await listTemplateStatuses(db, userId);
    const tplByKey = new Map(tpl.map((s) => [s.key, s]));

    // Stale template ID on PATCH triggers COW and updates the new project row
    const patchProj = await createProject(db, userId, { key: 'STLP', name: 'Stale Patch' });
    const patched = await updateProjectStatus(db, userId, patchProj.id, tplByKey.get('todo')!.id, {
      name: 'Up Next',
    });
    expect(patched.projectId).toBe(patchProj.id);
    expect(patched.key).toBe('todo');
    expect(patched.name).toBe('Up Next');
    expect(patched.id).not.toBe(tplByKey.get('todo')!.id);

    // Stale template IDs on DELETE (:status and reassignTo) trigger COW, remap items, and update completedAt
    const delProj = await createProject(db, userId, { key: 'STLD', name: 'Stale Delete' });
    const backlogItem = await createItem(db, userId, delProj.id, {
      title: 'Move to done',
      statusKey: 'backlog',
    });
    expect(backlogItem.item.completedAt).toBeNull();

    await deleteProjectStatus(db, userId, delProj.id, tplByKey.get('backlog')!.id, {
      reassignTo: tplByKey.get('done')!.id,
    });

    const movedItem = await getItem(db, userId, backlogItem.item.id);
    expect(movedItem.status.key).toBe('done');
    expect(movedItem.status.id).not.toBe(tplByKey.get('done')!.id);
    expect(movedItem.item.completedAt).not.toBeNull();

    const delProjStatuses = await listProjectStatuses(db, userId, delProj.id);
    expect(delProjStatuses.map((s) => [s.key, s.position])).toEqual([
      ['todo', 0],
      ['in_progress', 1],
      ['done', 2],
      ['cancelled', 3],
    ]);

    // Deleting a done status reassigning to non-done clears completedAt
    await createProjectStatus(db, userId, delProj.id, {
      key: 'shipped',
      name: 'Shipped',
      category: 'done',
    });
    await deleteProjectStatus(db, userId, delProj.id, 'done', { reassignTo: 'todo' });
    const clearedItem = await getItem(db, userId, backlogItem.item.id);
    expect(clearedItem.status.key).toBe('todo');
    expect(clearedItem.item.completedAt).toBeNull();
  });

  it('translates stale template IDs on reorder and rejects duplicate template ID + key', async () => {
    const userId = 'status-stale-reorder-user';
    await seedUser(userId, 'status-stale-reorder@example.com', 'pro');

    const tpl = await listTemplateStatuses(db, userId);
    const tplByKey = new Map(tpl.map((s) => [s.key, s]));
    const reorderProj = await createProject(db, userId, { key: 'STLR', name: 'Stale Reorder' });

    await expectDomainError(
      () =>
        reorderProjectStatuses(db, userId, reorderProj.id, {
          statuses: [tplByKey.get('todo')!.id, 'todo', 'in_progress', 'done', 'cancelled'],
        }),
      'validation_error',
      400,
    );
    // Rollback verified: failed reorder left project uncustomised
    expect((await getProject(db, userId, reorderProj.id)).statusesCustomizedAt).toBeNull();

    const reordered = await reorderProjectStatuses(db, userId, reorderProj.id, {
      statuses: [
        tplByKey.get('done')!.id,
        tplByKey.get('in_progress')!.id,
        'todo',
        tplByKey.get('backlog')!.id,
        tplByKey.get('cancelled')!.id,
      ],
    });
    expect(reordered.map((s) => [s.key, s.position])).toEqual([
      ['done', 0],
      ['in_progress', 1],
      ['todo', 2],
      ['backlog', 3],
      ['cancelled', 4],
    ]);
    expect(reordered.every((s) => s.projectId === reorderProj.id)).toBe(true);
  });

  it('blocks project status writes on Free tier and locked projects', async () => {
    const freeUserId = 'status-proj-free-user';
    await seedUser(freeUserId, 'status-proj-free@example.com', 'free');
    const freeProj = await createProject(db, freeUserId, { key: 'FREE', name: 'Free Proj' });

    await expectDomainError(
      () =>
        createProjectStatus(db, freeUserId, freeProj.id, {
          key: 'qa',
          name: 'QA',
          category: 'started',
        }),
      'plan_required',
      403,
      { entitlement: 'customStatuses' },
    );
    await expectDomainError(
      () => updateProjectStatus(db, freeUserId, freeProj.id, 'todo', { name: 'Nope' }),
      'plan_required',
      403,
      { entitlement: 'customStatuses' },
    );
    await expectDomainError(
      () =>
        reorderProjectStatuses(db, freeUserId, freeProj.id, {
          statuses: ['todo', 'backlog', 'in_progress', 'done', 'cancelled'],
        }),
      'plan_required',
      403,
      { entitlement: 'customStatuses' },
    );
    await expectDomainError(
      () => deleteProjectStatus(db, freeUserId, freeProj.id, 'backlog', { reassignTo: 'todo' }),
      'plan_required',
      403,
      { entitlement: 'customStatuses' },
    );

    const proUserId = 'status-proj-locked-user';
    await seedUser(proUserId, 'status-proj-locked@example.com', 'pro');
    const lockedProj = await createProject(db, proUserId, { key: 'LOCK', name: 'Locked' });
    await db.update(projects).set({ lockedAt: new Date() }).where(eq(projects.id, lockedProj.id));

    await expectDomainError(
      () =>
        createProjectStatus(db, proUserId, lockedProj.id, {
          key: 'qa',
          name: 'QA',
          category: 'started',
        }),
      'project_locked',
      403,
    );
    await expectDomainError(
      () => updateProjectStatus(db, proUserId, lockedProj.id, 'todo', { name: 'Nope' }),
      'project_locked',
      403,
    );
    await expectDomainError(
      () =>
        reorderProjectStatuses(db, proUserId, lockedProj.id, {
          statuses: ['todo', 'backlog', 'in_progress', 'done', 'cancelled'],
        }),
      'project_locked',
      403,
    );
    await expectDomainError(
      () => deleteProjectStatus(db, proUserId, lockedProj.id, 'backlog', { reassignTo: 'todo' }),
      'project_locked',
      403,
    );
  });

  it('rolls back copy-on-write on invariant and conflict errors', async () => {
    const proUserId = 'status-proj-rollback-user';
    await seedUser(proUserId, 'status-proj-rollback@example.com', 'pro');

    const rbProj = await createProject(db, proUserId, { key: 'RBAK', name: 'Rollback' });
    const tplDone = (await listTemplateStatuses(db, proUserId)).find((s) => s.key === 'done')!;
    const rbItem = await createItem(db, proUserId, rbProj.id, {
      title: 'Stay on template',
      statusKey: 'done',
    });

    await expectDomainError(
      () => updateProjectStatus(db, proUserId, rbProj.id, 'todo', { category: 'started' }),
      'invalid_status_invariant',
      422,
    );
    await expectDomainError(
      () => deleteProjectStatus(db, proUserId, rbProj.id, 'done', { reassignTo: 'todo' }),
      'invalid_status_invariant',
      422,
    );
    await expectDomainError(
      () =>
        createProjectStatus(db, proUserId, rbProj.id, {
          key: 'todo',
          name: 'Dup Todo',
          category: 'unstarted',
        }),
      'conflict',
      409,
    );

    // Confirm project is still completely uncustomised after all failed writes
    const rbProjAfter = await getProject(db, proUserId, rbProj.id);
    expect(rbProjAfter.statusesCustomizedAt).toBeNull();

    const projectOwnedRows = await db
      .select()
      .from(statuses)
      .where(and(eq(statuses.userId, proUserId), eq(statuses.projectId, rbProj.id)));
    expect(projectOwnedRows).toHaveLength(0);

    const rbItemAfter = await getItem(db, proUserId, rbItem.item.id);
    expect(rbItemAfter.status.id).toBe(tplDone.id);

    const rbCowEvents = await db
      .select()
      .from(itemEvents)
      .where(
        and(
          eq(itemEvents.userId, proUserId),
          eq(itemEvents.projectId, rbProj.id),
          eq(itemEvents.type, 'project.statuses_customized'),
        ),
      );
    expect(rbCowEvents).toHaveLength(0);
  });

  it('rejects invalid, missing, and incomplete project status writes without customising', async () => {
    const proUserId = 'status-proj-invalid-user';
    await seedUser(proUserId, 'status-proj-invalid@example.com', 'pro');

    const proj = await createProject(db, proUserId, { key: 'INVL', name: 'Invalid Writes' });

    await expectDomainError(
      () => deleteProjectStatus(db, proUserId, proj.id, 'backlog', { reassignTo: 'backlog' }),
      'validation_error',
      400,
    );
    await expectDomainError(
      () => deleteProjectStatus(db, proUserId, proj.id, 'backlog', { reassignTo: 'missing' }),
      'validation_error',
      400,
    );
    await expectDomainError(
      () =>
        deleteProjectStatus(db, proUserId, proj.id, '00000000-0000-0000-0000-000000000000', {
          reassignTo: 'todo',
        }),
      'not_found',
      404,
    );
    await expectDomainError(
      () => updateProjectStatus(db, proUserId, proj.id, 'missing', { name: 'Nope' }),
      'not_found',
      404,
    );
    await expectDomainError(
      () =>
        reorderProjectStatuses(db, proUserId, proj.id, {
          statuses: ['backlog', 'todo'],
        }),
      'validation_error',
      400,
    );
    await expectDomainError(
      () =>
        reorderProjectStatuses(db, proUserId, proj.id, {
          statuses: ['backlog', 'todo', 'in_progress', 'done', 'cancelled', 'extra'],
        }),
      'validation_error',
      400,
    );

    expect((await getProject(db, proUserId, proj.id)).statusesCustomizedAt).toBeNull();
  });
});
