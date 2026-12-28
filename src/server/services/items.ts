import { and, asc, desc, eq, ilike, ne, or, sql, type SQL } from 'drizzle-orm';
import { generateKeyBetween } from 'fractional-indexing';
import type { z } from 'zod';
import {
  createItemInputSchema,
  listItemsQuerySchema,
  moveItemInputSchema,
  updateItemInputSchema,
  type CreateItemInput,
  type Item,
  type ListItemsQuery,
  type MoveItemInput,
  type UpdateItemInput,
} from '../../shared/items.js';
import type { ItemStatus, StatusCategory } from '../../shared/statuses.js';
import type { AppDb } from '../db/client.js';
import type { DbExecutor } from '../db/executor.js';
import { items, projects, statuses } from '../db/schema.js';
import { DomainError } from '../errors.js';
import { appendEvent } from './events.js';
import { parseItemIdentifier, parseProjectIdentifier, UUID_RE } from './identifiers.js';
import { getProject, type ProjectRow } from './projects.js';
import { resolveStatuses, resolveStatusTarget, type StatusRow } from './statuses.js';

export type ItemRow = typeof items.$inferSelect;

export interface ItemRecord {
  item: ItemRow;
  projectKey: string;
  status: ItemStatus;
}

const parseInput = <T extends z.ZodType>(schema: T, input: unknown): z.output<T> => {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new DomainError('validation_error', 'Invalid request', 400, {
      issues: result.error.issues.map((issue) => ({
        path: issue.path.map(String).join('.'),
        message: issue.message,
      })),
    });
  }
  return result.data;
};

const toItemStatus = (row: StatusRow): ItemStatus => ({
  id: row.id,
  key: row.key,
  name: row.name,
  category: row.category,
});

export const serializeItem = ({ item, projectKey, status }: ItemRecord): Item => ({
  id: item.id,
  ref: `${projectKey}-${item.number}`,
  projectId: item.projectId,
  number: item.number,
  title: item.title,
  description: item.description,
  status: {
    id: status.id,
    key: status.key,
    name: status.name,
    category: status.category,
  },
  priority: item.priority,
  rank: item.rank,
  dueOn: item.dueOn,
  completedAt: item.completedAt ? item.completedAt.toISOString() : null,
  createdAt: item.createdAt.toISOString(),
  updatedAt: item.updatedAt.toISOString(),
});

const generateKeyAfter = (lastRank: string | null): string => generateKeyBetween(lastRank, null);

const escapeLikePattern = (value: string): string => value.replace(/[\\%_]/g, '\\$&');

const nextCompletedAt = (
  currentCategory: StatusCategory,
  targetCategory: StatusCategory,
  existingCompletedAt: Date | null,
  now: Date,
): Date | null => {
  if (targetCategory === 'done' && currentCategory !== 'done') {
    return now;
  }
  if (targetCategory !== 'done' && currentCategory === 'done') {
    return null;
  }
  return existingCompletedAt;
};

const findLastRankInColumn = async (
  tx: DbExecutor,
  projectId: string,
  statusId: string,
  excludeItemId?: string,
): Promise<string | null> => {
  const conditions: SQL[] = [eq(items.projectId, projectId), eq(items.statusId, statusId)];
  if (excludeItemId !== undefined) {
    conditions.push(ne(items.id, excludeItemId));
  }

  const [lastRow] = await tx
    .select({ rank: items.rank })
    .from(items)
    .where(and(...conditions))
    .orderBy(desc(items.rank), desc(items.number))
    .limit(1);

  return lastRow?.rank ?? null;
};

const findAndLockItemForMutation = async (
  tx: DbExecutor,
  userId: string,
  idOrRef: string,
): Promise<{ project: ProjectRow; item: ItemRow; status: StatusRow }> => {
  const identifier = parseItemIdentifier(idOrRef);
  let project: ProjectRow | undefined;

  if (identifier.kind === 'ref') {
    const [proj] = await tx
      .select()
      .from(projects)
      .where(
        and(eq(projects.userId, userId), eq(sql`upper(${projects.key})`, identifier.projectKey)),
      )
      .for('update')
      .limit(1);
    project = proj;
  } else {
    const [lookup] = await tx
      .select({ projectId: items.projectId })
      .from(items)
      .innerJoin(projects, eq(items.projectId, projects.id))
      .where(and(eq(projects.userId, userId), eq(items.id, identifier.value)))
      .limit(1);

    if (!lookup) {
      throw new DomainError('not_found', 'Item not found', 404);
    }

    const [proj] = await tx
      .select()
      .from(projects)
      .where(and(eq(projects.userId, userId), eq(projects.id, lookup.projectId)))
      .for('update')
      .limit(1);
    project = proj;
  }

  if (!project) {
    throw new DomainError('not_found', 'Item not found', 404);
  }

  const itemCondition =
    identifier.kind === 'id'
      ? and(eq(items.projectId, project.id), eq(items.id, identifier.value))
      : and(eq(items.projectId, project.id), eq(items.number, identifier.number));

  const [row] = await tx
    .select({ item: items, status: statuses })
    .from(items)
    .innerJoin(statuses, eq(items.statusId, statuses.id))
    .where(itemCondition)
    .limit(1);

  if (!row) {
    throw new DomainError('not_found', 'Item not found', 404);
  }

  if (project.lockedAt !== null) {
    throw new DomainError('project_locked', 'Project is locked', 403);
  }

  return { project, item: row.item, status: row.status };
};

export const createItem = async (
  db: AppDb,
  userId: string,
  projectIdOrKey: string,
  input: CreateItemInput,
): Promise<ItemRecord> => {
  const parsed = parseInput(createItemInputSchema, input);
  const projectIdentifier = parseProjectIdentifier(projectIdOrKey);

  return db.transaction(async (tx) => {
    const projectCondition =
      projectIdentifier.kind === 'id'
        ? and(eq(projects.userId, userId), eq(projects.id, projectIdentifier.value))
        : and(
            eq(projects.userId, userId),
            eq(sql`upper(${projects.key})`, projectIdentifier.value),
          );

    const [project] = await tx
      .update(projects)
      .set({
        itemSeq: sql`${projects.itemSeq} + 1`,
      })
      .where(projectCondition)
      .returning();

    if (!project) {
      throw new DomainError('not_found', 'Project not found', 404);
    }
    if (project.lockedAt !== null) {
      throw new DomainError('project_locked', 'Project is locked', 403);
    }

    const resolvedStatuses = await resolveStatuses(tx, userId, project);
    const targetStatus = resolveStatusTarget(resolvedStatuses, {
      statusKey: parsed.statusKey,
      statusId: parsed.statusId,
    });

    const lastRank = await findLastRankInColumn(tx, project.id, targetStatus.id);
    const rank = generateKeyAfter(lastRank);
    const now = new Date();
    const completedAt = targetStatus.category === 'done' ? now : null;

    const [createdRow] = await tx
      .insert(items)
      .values({
        projectId: project.id,
        number: project.itemSeq,
        title: parsed.title,
        description: parsed.description,
        statusId: targetStatus.id,
        priority: parsed.priority,
        rank,
        dueOn: parsed.dueOn,
        completedAt,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    const created = createdRow as ItemRow;
    const ref = `${project.key}-${created.number}`;

    await appendEvent(tx, {
      userId,
      projectId: project.id,
      itemId: created.id,
      type: 'item.created',
      payload: {
        ref,
        number: created.number,
        title: created.title,
        statusKey: targetStatus.key,
      },
    });

    return {
      item: created,
      projectKey: project.key,
      status: toItemStatus(targetStatus),
    };
  });
};

export const getItem = async (
  db: DbExecutor,
  userId: string,
  idOrRef: string,
): Promise<ItemRecord> => {
  const identifier = parseItemIdentifier(idOrRef);
  const condition =
    identifier.kind === 'id'
      ? and(eq(projects.userId, userId), eq(items.id, identifier.value))
      : and(
          eq(projects.userId, userId),
          eq(sql`upper(${projects.key})`, identifier.projectKey),
          eq(items.number, identifier.number),
        );

  const [row] = await db
    .select({
      item: items,
      projectKey: projects.key,
      status: statuses,
    })
    .from(items)
    .innerJoin(projects, eq(items.projectId, projects.id))
    .innerJoin(statuses, eq(items.statusId, statuses.id))
    .where(condition)
    .limit(1);

  if (!row) {
    throw new DomainError('not_found', 'Item not found', 404);
  }

  return {
    item: row.item,
    projectKey: row.projectKey,
    status: toItemStatus(row.status),
  };
};

export const listItems = async (
  db: DbExecutor,
  userId: string,
  projectIdOrKey: string,
  query: ListItemsQuery = {},
): Promise<ItemRecord[]> => {
  const parsed = parseInput(listItemsQuerySchema, query);
  const project = await getProject(db, userId, projectIdOrKey);

  if (parsed.statusId !== undefined && !UUID_RE.test(parsed.statusId)) {
    return [];
  }

  const conditions: SQL[] = [eq(projects.userId, userId), eq(items.projectId, project.id)];

  if (parsed.statusKey !== undefined) {
    conditions.push(eq(statuses.key, parsed.statusKey));
  }
  if (parsed.statusId !== undefined) {
    conditions.push(eq(items.statusId, parsed.statusId));
  }
  if (parsed.category !== undefined) {
    conditions.push(eq(statuses.category, parsed.category));
  }
  if (parsed.priority !== undefined) {
    conditions.push(eq(items.priority, parsed.priority));
  }
  if (parsed.q !== undefined) {
    const pattern = `%${escapeLikePattern(parsed.q)}%`;
    const searchCondition = or(ilike(items.title, pattern), ilike(items.description, pattern));
    if (searchCondition) {
      conditions.push(searchCondition);
    }
  }

  const rows = await db
    .select({
      item: items,
      projectKey: projects.key,
      status: statuses,
    })
    .from(items)
    .innerJoin(projects, eq(items.projectId, projects.id))
    .innerJoin(statuses, eq(items.statusId, statuses.id))
    .where(and(...conditions))
    .orderBy(asc(items.rank), asc(items.number));

  return rows.map((row) => ({
    item: row.item,
    projectKey: row.projectKey,
    status: toItemStatus(row.status),
  }));
};

export const updateItem = async (
  db: AppDb,
  userId: string,
  idOrRef: string,
  input: UpdateItemInput,
): Promise<ItemRecord> => {
  const parsed = parseInput(updateItemInputSchema, input);

  return db.transaction(async (tx) => {
    const {
      project,
      item: existing,
      status: currentStatus,
    } = await findAndLockItemForMutation(tx, userId, idOrRef);

    const now = new Date();
    const updates: Partial<typeof items.$inferInsert> = {
      updatedAt: now,
    };
    const changedPayload: Record<string, unknown> = {};

    if (parsed.title !== undefined) {
      updates.title = parsed.title;
      changedPayload.title = parsed.title;
    }
    if (parsed.description !== undefined) {
      updates.description = parsed.description;
      changedPayload.description = parsed.description;
    }
    if (parsed.priority !== undefined) {
      updates.priority = parsed.priority;
      changedPayload.priority = parsed.priority;
    }
    if (parsed.dueOn !== undefined) {
      updates.dueOn = parsed.dueOn;
      changedPayload.dueOn = parsed.dueOn;
    }

    let targetStatus = currentStatus;
    let statusChanged = false;

    if (parsed.statusKey !== undefined || parsed.statusId !== undefined) {
      const resolvedStatuses = await resolveStatuses(tx, userId, project);
      targetStatus = resolveStatusTarget(resolvedStatuses, {
        statusKey: parsed.statusKey,
        statusId: parsed.statusId,
      });

      if (targetStatus.id !== currentStatus.id) {
        statusChanged = true;
        const lastRank = await findLastRankInColumn(tx, project.id, targetStatus.id, existing.id);
        const newRank = generateKeyAfter(lastRank);
        updates.statusId = targetStatus.id;
        updates.rank = newRank;
        updates.completedAt = nextCompletedAt(
          currentStatus.category,
          targetStatus.category,
          existing.completedAt,
          now,
        );
        changedPayload.statusKey = targetStatus.key;
        changedPayload.rank = newRank;
      }
    }

    const [updatedRow] = await tx
      .update(items)
      .set(updates)
      .where(and(eq(items.id, existing.id), eq(items.projectId, project.id)))
      .returning();

    const updated = updatedRow as ItemRow;

    await appendEvent(tx, {
      userId,
      projectId: project.id,
      itemId: updated.id,
      type: 'item.updated',
      payload: changedPayload,
    });

    if (statusChanged) {
      await appendEvent(tx, {
        userId,
        projectId: project.id,
        itemId: updated.id,
        type: 'item.status_changed',
        payload: {
          from: currentStatus.key,
          to: targetStatus.key,
        },
      });
    }

    return {
      item: updated,
      projectKey: project.key,
      status: toItemStatus(targetStatus),
    };
  });
};

export const moveItem = async (
  db: AppDb,
  userId: string,
  idOrRef: string,
  input: MoveItemInput,
): Promise<ItemRecord> => {
  const parsed = parseInput(moveItemInputSchema, input);

  return db.transaction(async (tx) => {
    const {
      project,
      item: existing,
      status: currentStatus,
    } = await findAndLockItemForMutation(tx, userId, idOrRef);

    let targetStatus = currentStatus;
    if (parsed.statusKey !== undefined || parsed.statusId !== undefined) {
      const resolvedStatuses = await resolveStatuses(tx, userId, project);
      targetStatus = resolveStatusTarget(resolvedStatuses, {
        statusKey: parsed.statusKey,
        statusId: parsed.statusId,
      });
    }

    const afterItemId = parsed.afterItemId?.toLowerCase();
    const beforeItemId = parsed.beforeItemId?.toLowerCase();

    if (afterItemId !== undefined) {
      if (!UUID_RE.test(afterItemId) || afterItemId === existing.id) {
        throw new DomainError('validation_error', 'Invalid request', 400, {
          issues: [{ path: 'afterItemId', message: 'Invalid neighbour item' }],
        });
      }
    }
    if (beforeItemId !== undefined) {
      if (!UUID_RE.test(beforeItemId) || beforeItemId === existing.id) {
        throw new DomainError('validation_error', 'Invalid request', 400, {
          issues: [{ path: 'beforeItemId', message: 'Invalid neighbour item' }],
        });
      }
    }
    if (afterItemId !== undefined && beforeItemId !== undefined && afterItemId === beforeItemId) {
      throw new DomainError('validation_error', 'Invalid request', 400, {
        issues: [
          { path: 'afterItemId', message: 'afterItemId and beforeItemId must be different' },
        ],
      });
    }

    const columnItems = await tx
      .select({ id: items.id, rank: items.rank })
      .from(items)
      .where(
        and(
          eq(items.projectId, project.id),
          eq(items.statusId, targetStatus.id),
          ne(items.id, existing.id),
        ),
      )
      .orderBy(asc(items.rank), asc(items.number));

    let afterRank: string | null = null;
    let beforeRank: string | null = null;

    if (afterItemId === undefined && beforeItemId === undefined) {
      afterRank = columnItems.at(-1)?.rank ?? null;
      beforeRank = null;
    } else if (afterItemId !== undefined && beforeItemId === undefined) {
      const idx = columnItems.findIndex((row) => row.id === afterItemId);
      if (idx === -1) {
        throw new DomainError('validation_error', 'Invalid request', 400, {
          issues: [{ path: 'afterItemId', message: 'Neighbour item not found in target column' }],
        });
      }
      afterRank = columnItems[idx]!.rank;
      beforeRank = columnItems[idx + 1]?.rank ?? null;
    } else if (afterItemId === undefined && beforeItemId !== undefined) {
      const idx = columnItems.findIndex((row) => row.id === beforeItemId);
      if (idx === -1) {
        throw new DomainError('validation_error', 'Invalid request', 400, {
          issues: [{ path: 'beforeItemId', message: 'Neighbour item not found in target column' }],
        });
      }
      afterRank = idx > 0 ? columnItems[idx - 1]!.rank : null;
      beforeRank = columnItems[idx]!.rank;
    } else {
      const afterIdx = columnItems.findIndex((row) => row.id === afterItemId);
      if (afterIdx === -1) {
        throw new DomainError('validation_error', 'Invalid request', 400, {
          issues: [{ path: 'afterItemId', message: 'Neighbour item not found in target column' }],
        });
      }
      const beforeIdx = columnItems.findIndex((row) => row.id === beforeItemId);
      if (beforeIdx === -1) {
        throw new DomainError('validation_error', 'Invalid request', 400, {
          issues: [{ path: 'beforeItemId', message: 'Neighbour item not found in target column' }],
        });
      }
      const candidateAfter = columnItems[afterIdx]!.rank;
      const candidateBefore = columnItems[beforeIdx]!.rank;
      if (afterIdx >= beforeIdx || candidateAfter >= candidateBefore) {
        throw new DomainError('validation_error', 'Invalid request', 400, {
          issues: [{ path: 'afterItemId', message: 'afterItemId must appear before beforeItemId' }],
        });
      }
      afterRank = candidateAfter;
      beforeRank = candidateBefore;
    }

    const newRank = generateKeyBetween(afterRank, beforeRank);
    const now = new Date();
    const statusChanged = targetStatus.id !== currentStatus.id;
    const completedAt = statusChanged
      ? nextCompletedAt(currentStatus.category, targetStatus.category, existing.completedAt, now)
      : existing.completedAt;

    const [updatedRow] = await tx
      .update(items)
      .set({
        statusId: targetStatus.id,
        rank: newRank,
        completedAt,
        updatedAt: now,
      })
      .where(and(eq(items.id, existing.id), eq(items.projectId, project.id)))
      .returning();

    const updated = updatedRow as ItemRow;

    if (statusChanged) {
      await appendEvent(tx, {
        userId,
        projectId: project.id,
        itemId: updated.id,
        type: 'item.status_changed',
        payload: {
          from: currentStatus.key,
          to: targetStatus.key,
        },
      });
    } else {
      await appendEvent(tx, {
        userId,
        projectId: project.id,
        itemId: updated.id,
        type: 'item.updated',
        payload: {
          rank: newRank,
        },
      });
    }

    return {
      item: updated,
      projectKey: project.key,
      status: toItemStatus(targetStatus),
    };
  });
};

export const deleteItem = async (db: AppDb, userId: string, idOrRef: string): Promise<void> => {
  await db.transaction(async (tx) => {
    const { project, item: existing } = await findAndLockItemForMutation(tx, userId, idOrRef);

    await tx.delete(items).where(and(eq(items.id, existing.id), eq(items.projectId, project.id)));

    await appendEvent(tx, {
      userId,
      projectId: project.id,
      itemId: existing.id,
      type: 'item.deleted',
      payload: {
        ref: `${project.key}-${existing.number}`,
        title: existing.title,
      },
    });
  });
};
