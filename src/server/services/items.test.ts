import { resolve } from 'node:path';
import { NetlifyDB } from '@netlify/database-dev';
import { asc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { itemSchema } from '../../shared/items.js';
import { createDb, type AppDb } from '../db/client.js';
import { itemEvents, projects, user } from '../db/schema.js';
import { DomainError } from '../errors.js';
import {
  createItem,
  deleteItem,
  getItem,
  listItems,
  moveItem,
  serializeItem,
  updateItem,
} from './items.js';
import { createProject } from './projects.js';
import { listProjectStatuses } from './statuses.js';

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

describe('items service', () => {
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

  it('allocates item_seq, resolves by UUID and case-insensitive ref, and applies default status', async () => {
    const userId = 'items-basic-user';
    await seedUser(userId, 'items-basic@example.com');
    const project = await createProject(db, userId, { key: 'WEB', name: 'Website' });
    const projectStatuses = await listProjectStatuses(db, userId, project.id);
    const doneStatus = projectStatuses.find((s) => s.key === 'done')!;

    const first = await createItem(db, userId, 'web', {
      title: '  First task  ',
      description: 'Details',
      priority: 2,
      dueOn: '2026-12-31',
    });

    expect(first.item.number).toBe(1);
    expect(first.item.title).toBe('First task');
    expect(first.item.priority).toBe(2);
    expect(first.item.dueOn).toBe('2026-12-31');
    expect(first.item.completedAt).toBeNull();
    expect(first.status.key).toBe('backlog');

    const serialized = serializeItem(first);
    expect(itemSchema.parse(serialized)).toEqual(serialized);
    expect(serialized.ref).toBe('WEB-1');

    // Lookup by UUID, uppercase ref, lowercase ref
    expect((await getItem(db, userId, first.item.id)).item.id).toBe(first.item.id);
    expect((await getItem(db, userId, 'WEB-1')).item.id).toBe(first.item.id);
    expect((await getItem(db, userId, 'web-1')).item.id).toBe(first.item.id);

    // Invalid identifiers -> 404 (not 500)
    await expectDomainError(getItem(db, userId, 'not-a-valid-ref!!'), 'not_found', 404);
    await expectDomainError(getItem(db, userId, 'WEB-999'), 'not_found', 404);
    await expectDomainError(
      getItem(db, userId, '550e8400-e29b-41d4-a716-446655440000'),
      'not_found',
      404,
    );

    // Create directly in done via statusId sets completedAt
    const second = await createItem(db, userId, project.id, {
      title: 'Already done',
      statusId: doneStatus.id,
    });
    expect(second.item.number).toBe(2);
    expect(second.status.key).toBe('done');
    expect(second.item.completedAt).not.toBeNull();

    // Reject both statusKey and statusId
    await expectDomainError(
      createItem(db, userId, 'WEB', {
        title: 'Bad',
        statusKey: 'todo',
        statusId: doneStatus.id,
      }),
      'validation_error',
      400,
    );

    // Reject unknown statusKey / statusId
    await expectDomainError(
      createItem(db, userId, 'WEB', { title: 'Bad', statusKey: 'missing' }),
      'validation_error',
      400,
      { issues: [{ path: 'statusKey', message: 'Status not found in project' }] },
    );
    await expectDomainError(
      createItem(db, userId, 'WEB', { title: 'Bad', statusId: 'not-a-real-status' }),
      'validation_error',
      400,
      { issues: [{ path: 'statusId', message: 'Status not found in project' }] },
    );
  });

  it('filters items by statusKey, statusId, category, priority, and escaped q', async () => {
    const userId = 'items-filter-user';
    await seedUser(userId, 'items-filter@example.com');
    const project = await createProject(db, userId, { key: 'FLT', name: 'Filter Project' });
    const projectStatuses = await listProjectStatuses(db, userId, project.id);
    const todoStatus = projectStatuses.find((s) => s.key === 'todo')!;

    await createItem(db, userId, project.id, {
      title: '100% coverage target',
      description: 'Check user_id escaping',
      statusKey: 'todo',
      priority: 4,
    });
    await createItem(db, userId, project.id, {
      title: '1000 items benchmark',
      description: 'Path C:\\temp\\log',
      statusKey: 'in_progress',
      priority: 1,
    });
    await createItem(db, userId, project.id, {
      title: 'Ship release',
      description: 'All green',
      statusKey: 'done',
      priority: 4,
    });

    const byStatusKey = await listItems(db, userId, 'flt', { statusKey: 'todo' });
    expect(byStatusKey.map((r) => r.item.title)).toEqual(['100% coverage target']);

    const byStatusId = await listItems(db, userId, 'FLT', { statusId: todoStatus.id });
    expect(byStatusId.map((r) => r.item.title)).toEqual(['100% coverage target']);

    // Non-UUID statusId returns empty list without Postgres 22P02
    expect(await listItems(db, userId, 'FLT', { statusId: 'not-a-uuid' })).toEqual([]);

    const byCategory = await listItems(db, userId, 'FLT', { category: 'done' });
    expect(byCategory.map((r) => r.item.title)).toEqual(['Ship release']);

    const byPriority = await listItems(db, userId, 'FLT', { priority: 4 });
    expect(byPriority).toHaveLength(2);

    // Literal % in q must not match '1000'
    const byPercent = await listItems(db, userId, 'FLT', { q: '100%' });
    expect(byPercent.map((r) => r.item.title)).toEqual(['100% coverage target']);

    // Literal _ in description
    const byUnderscore = await listItems(db, userId, 'FLT', { q: 'user_id' });
    expect(byUnderscore.map((r) => r.item.title)).toEqual(['100% coverage target']);

    // Literal \ in description
    const byBackslash = await listItems(db, userId, 'FLT', { q: 'C:\\temp' });
    expect(byBackslash.map((r) => r.item.title)).toEqual(['1000 items benchmark']);
  });

  it('supports updateItem, moveItem ordering, completedAt transitions, deleteItem, and item_events', async () => {
    const userId = 'items-move-user';
    await seedUser(userId, 'items-move@example.com');
    const project = await createProject(db, userId, { key: 'MOV', name: 'Move Project' });

    const a = await createItem(db, userId, project.id, { title: 'A', statusKey: 'todo' });
    const b = await createItem(db, userId, project.id, { title: 'B', statusKey: 'todo' });
    const c = await createItem(db, userId, project.id, { title: 'C', statusKey: 'todo' });
    const otherCol = await createItem(db, userId, project.id, {
      title: 'Other',
      statusKey: 'backlog',
    });

    const getOrder = async (statusKey: string) =>
      (await listItems(db, userId, project.id, { statusKey })).map((r) => r.item.title);

    expect(await getOrder('todo')).toEqual(['A', 'B', 'C']);

    // Move C to the start (beforeItemId = A)
    await moveItem(db, userId, c.item.id, { beforeItemId: a.item.id });
    expect(await getOrder('todo')).toEqual(['C', 'A', 'B']);

    // Move C between A and B (afterItemId = A, beforeItemId = B)
    await moveItem(db, userId, 'mov-3', { afterItemId: a.item.id, beforeItemId: b.item.id });
    expect(await getOrder('todo')).toEqual(['A', 'C', 'B']);

    // Move A directly below B (only afterItemId = B -> end)
    await moveItem(db, userId, a.item.id, { afterItemId: b.item.id });
    expect(await getOrder('todo')).toEqual(['C', 'B', 'A']);

    // Move C to end (neither neighbour given)
    await moveItem(db, userId, c.item.id, {});
    expect(await getOrder('todo')).toEqual(['B', 'A', 'C']);

    // Reject neighbour from another column
    await expectDomainError(
      moveItem(db, userId, a.item.id, { afterItemId: otherCol.item.id }),
      'validation_error',
      400,
      { issues: [{ path: 'afterItemId', message: 'Neighbour item not found in target column' }] },
    );
    await expectDomainError(
      moveItem(db, userId, a.item.id, { beforeItemId: otherCol.item.id }),
      'validation_error',
      400,
      { issues: [{ path: 'beforeItemId', message: 'Neighbour item not found in target column' }] },
    );

    // Reject inverted neighbours (B is before C, so afterItemId=C, beforeItemId=B is invalid)
    await expectDomainError(
      moveItem(db, userId, a.item.id, { afterItemId: c.item.id, beforeItemId: b.item.id }),
      'validation_error',
      400,
    );

    // Reject self or non-UUID neighbour
    await expectDomainError(
      moveItem(db, userId, a.item.id, { afterItemId: a.item.id }),
      'validation_error',
      400,
    );
    await expectDomainError(
      moveItem(db, userId, a.item.id, { beforeItemId: 'not-a-uuid' }),
      'validation_error',
      400,
    );

    // Move A to done -> completedAt set
    const movedToDone = await moveItem(db, userId, a.item.id, { statusKey: 'done' });
    expect(movedToDone.status.key).toBe('done');
    expect(movedToDone.item.completedAt).not.toBeNull();

    // Move A back to todo -> completedAt cleared
    const movedBack = await moveItem(db, userId, a.item.id, { statusKey: 'todo' });
    expect(movedBack.status.key).toBe('todo');
    expect(movedBack.item.completedAt).toBeNull();

    // updateItem: fields + status change to done sets completedAt
    const updatedDone = await updateItem(db, userId, 'MOV-1', {
      title: 'A updated',
      description: 'New desc',
      priority: 3,
      dueOn: '2027-01-15',
      statusKey: 'done',
    });
    expect(updatedDone.item.title).toBe('A updated');
    expect(updatedDone.item.priority).toBe(3);
    expect(updatedDone.item.dueOn).toBe('2027-01-15');
    expect(updatedDone.item.completedAt).not.toBeNull();

    // updateItem: leave done clears completedAt and dueOn can be cleared to null
    const updatedBack = await updateItem(db, userId, a.item.id, {
      dueOn: null,
      statusKey: 'in_progress',
    });
    expect(updatedBack.item.dueOn).toBeNull();
    expect(updatedBack.item.completedAt).toBeNull();

    // deleteItem
    await deleteItem(db, userId, 'mov-1');
    await expectDomainError(getItem(db, userId, a.item.id), 'not_found', 404);

    // Verify item_events for item A
    const events = await db
      .select()
      .from(itemEvents)
      .where(eq(itemEvents.itemId, a.item.id))
      .orderBy(asc(itemEvents.createdAt));

    const types = events.map((e) => e.type);
    expect(types).toContain('item.created');
    expect(types).toContain('item.updated');
    expect(types).toContain('item.status_changed');
    expect(types.at(-1)).toBe('item.deleted');
    expect(events.at(-1)?.payload).toEqual({ ref: 'MOV-1', title: 'A updated' });
  });

  it('rejects mutations on locked projects with 403 and rolls back item_seq', async () => {
    const userId = 'items-locked-user';
    await seedUser(userId, 'items-locked@example.com');
    const project = await createProject(db, userId, { key: 'LCK', name: 'Locked Project' });
    const item = await createItem(db, userId, project.id, { title: 'Before lock' });

    await db.update(projects).set({ lockedAt: new Date() }).where(eq(projects.id, project.id));

    await expectDomainError(
      createItem(db, userId, project.id, { title: 'Blocked create' }),
      'project_locked',
      403,
    );

    // Verify item_seq was rolled back to 1
    const [projRow] = await db.select().from(projects).where(eq(projects.id, project.id));
    expect(projRow?.itemSeq).toBe(1);

    await expectDomainError(
      updateItem(db, userId, item.item.id, { title: 'Blocked update' }),
      'project_locked',
      403,
    );
    await expectDomainError(
      moveItem(db, userId, 'LCK-1', { statusKey: 'done' }),
      'project_locked',
      403,
    );
    await expectDomainError(deleteItem(db, userId, item.item.id), 'project_locked', 403);
  });

  it('serialises createItem via project UPDATE before rank read and emits FOR UPDATE on moveItem', async () => {
    const userId = 'items-serial-user';
    await seedUser(userId, 'items-serial@example.com');
    const project = await createProject(db, userId, { key: 'CON', name: 'Concurrent' });

    // Sequential creates allocate unique sequential numbers and strictly increasing ranks.
    const created = [];
    for (const n of [1, 2, 3, 4, 5]) {
      created.push(
        await createItem(db, userId, project.id, { title: `Task ${n}`, statusKey: 'todo' }),
      );
    }

    expect(created.map((r) => r.item.number)).toEqual([1, 2, 3, 4, 5]);
    const ranks = created.map((r) => r.item.rank);
    expect(new Set(ranks).size).toBe(5);
    for (let i = 1; i < ranks.length; i += 1) {
      expect(ranks[i - 1]! < ranks[i]!).toBe(true);
    }

    // @netlify/database-dev runs single-backend PGlite without cross-session row locks, so verify
    // that createItem acquires the project row lock (UPDATE projects SET item_seq = item_seq + 1)
    // before reading items.rank, and that moveItem emits SELECT ... FROM "projects" ... FOR UPDATE.
    const capturedCreateOps: string[] = [];
    const originalTransaction = db.transaction.bind(db);
    const spyCreateDb = new Proxy(db, {
      get(target, prop, receiver) {
        if (prop === 'transaction') {
          return (cb: Parameters<AppDb['transaction']>[0]) =>
            originalTransaction(async (tx) => {
              const originalUpdate = tx.update.bind(tx);
              const originalSelect = tx.select.bind(tx);
              const spyTx = new Proxy(tx, {
                get(txTarget, txProp, txReceiver) {
                  if (txProp === 'update') {
                    return (...args: Parameters<typeof tx.update>) => {
                      capturedCreateOps.push('update');
                      return originalUpdate(...args);
                    };
                  }
                  if (txProp === 'select') {
                    return (...args: Parameters<typeof tx.select>) => {
                      capturedCreateOps.push('select');
                      return originalSelect(...args);
                    };
                  }
                  return Reflect.get(txTarget, txProp, txReceiver);
                },
              });
              return cb(spyTx);
            });
        }
        return Reflect.get(target, prop, receiver);
      },
    });

    const sixth = await createItem(spyCreateDb, userId, project.id, {
      title: 'Task 6',
      statusKey: 'todo',
    });
    expect(sixth.item.number).toBe(6);
    expect(capturedCreateOps[0]).toBe('update');
    expect(capturedCreateOps.indexOf('select')).toBeGreaterThan(0);

    const capturedForUpdate: Array<{ sql: string; params: unknown[] }> = [];
    const spyMoveDb = new Proxy(db, {
      get(target, prop, receiver) {
        if (prop === 'transaction') {
          return (cb: Parameters<AppDb['transaction']>[0]) =>
            originalTransaction(async (tx) => {
              const originalSelect = tx.select.bind(tx);
              const spyTx = new Proxy(tx, {
                get(txTarget, txProp, txReceiver) {
                  if (txProp === 'select') {
                    return (...args: Parameters<typeof tx.select>) => {
                      const qb = originalSelect(...args);
                      const originalFrom = qb.from.bind(qb);
                      return Object.assign(qb, {
                        from(...fromArgs: Parameters<typeof qb.from>) {
                          const fromQb = originalFrom(...fromArgs);
                          const originalWhere = fromQb.where.bind(fromQb);
                          return Object.assign(fromQb, {
                            where(...whereArgs: Parameters<typeof fromQb.where>) {
                              const whereQb = originalWhere(...whereArgs);
                              const originalFor = whereQb.for.bind(whereQb);
                              return Object.assign(whereQb, {
                                for(...forArgs: Parameters<typeof whereQb.for>) {
                                  const forQb = originalFor(...forArgs);
                                  capturedForUpdate.push(forQb.toSQL());
                                  return forQb;
                                },
                              });
                            },
                          });
                        },
                      });
                    };
                  }
                  return Reflect.get(txTarget, txProp, txReceiver);
                },
              });
              return cb(spyTx);
            });
        }
        return Reflect.get(target, prop, receiver);
      },
    });

    await moveItem(spyMoveDb, userId, 'CON-6', { beforeItemId: created[0]!.item.id });
    expect(capturedForUpdate).toHaveLength(1);
    expect(capturedForUpdate[0]?.sql.toLowerCase()).toContain('from "projects"');
    expect(capturedForUpdate[0]?.sql.toLowerCase()).toContain('for update');
  });

  it('enforces cross-user isolation on all item operations', async () => {
    const ownerId = 'items-iso-owner';
    const otherId = 'items-iso-other';
    await seedUser(ownerId, 'items-iso-owner@example.com');
    await seedUser(otherId, 'items-iso-other@example.com');

    const project = await createProject(db, ownerId, { key: 'OWN', name: 'Owner' });
    const item = await createItem(db, ownerId, project.id, { title: 'Secret' });

    await expectDomainError(listItems(db, otherId, project.id), 'not_found', 404);
    await expectDomainError(
      createItem(db, otherId, project.id, { title: 'Nope' }),
      'not_found',
      404,
    );
    await expectDomainError(getItem(db, otherId, item.item.id), 'not_found', 404);
    await expectDomainError(getItem(db, otherId, 'OWN-1'), 'not_found', 404);
    await expectDomainError(
      updateItem(db, otherId, item.item.id, { title: 'Hack' }),
      'not_found',
      404,
    );
    await expectDomainError(
      moveItem(db, otherId, 'OWN-1', { statusKey: 'done' }),
      'not_found',
      404,
    );
    await expectDomainError(deleteItem(db, otherId, item.item.id), 'not_found', 404);
  });
});
