import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type { z } from 'zod';
import {
  createStatusInputSchema,
  deleteStatusInputSchema,
  reorderStatusesInputSchema,
  updateStatusInputSchema,
  type CreateStatusInput,
  type DeleteStatusInput,
  type ReorderStatusesInput,
  type Status,
  type StatusCategory,
  type UpdateStatusInput,
} from '../../shared/statuses.js';
import type { AppDb } from '../db/client.js';
import { isUniqueViolation } from '../db/errors.js';
import type { DbExecutor } from '../db/executor.js';
import { items, projects, statuses } from '../db/schema.js';
import { assertCapability, getEntitlements } from '../entitlements/plans.js';
import { DomainError } from '../errors.js';
import { appendEvent } from './events.js';
import { UUID_RE } from './identifiers.js';
import { lockAccount } from './locks.js';
import { getProject, type ProjectRow } from './projects.js';

export type StatusRow = typeof statuses.$inferSelect;

export interface StatusTargetInput {
  statusKey?: string;
  statusId?: string;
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

export const nextCompletedAt = (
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

export const assertStatusInvariants = (rows: readonly Pick<StatusRow, 'category'>[]): void => {
  const hasUnstarted = rows.some((row) => row.category === 'unstarted');
  const hasDone = rows.some((row) => row.category === 'done');
  if (!hasUnstarted || !hasDone) {
    throw new DomainError(
      'invalid_status_invariant',
      'At least one unstarted and one done status are required',
      422,
    );
  }
};

export const matchStatus = (rows: readonly StatusRow[], idOrKey: string): StatusRow | undefined => {
  const trimmed = idOrKey.trim();
  if (UUID_RE.test(trimmed)) {
    const normalizedId = trimmed.toLowerCase();
    return rows.find((row) => row.id === normalizedId);
  }
  return rows.find((row) => row.key === trimmed);
};

export const serializeStatus = (row: StatusRow): Status => ({
  id: row.id,
  key: row.key,
  name: row.name,
  category: row.category,
  position: row.position,
});

const loadTemplateStatuses = async (db: DbExecutor, userId: string): Promise<StatusRow[]> =>
  db
    .select()
    .from(statuses)
    .where(and(eq(statuses.userId, userId), isNull(statuses.projectId)))
    .orderBy(asc(statuses.position));

export const resolveStatuses = async (
  db: DbExecutor,
  userId: string,
  project: ProjectRow,
): Promise<StatusRow[]> => {
  const condition =
    project.statusesCustomizedAt !== null
      ? and(eq(statuses.userId, userId), eq(statuses.projectId, project.id))
      : and(eq(statuses.userId, userId), isNull(statuses.projectId));

  return db.select().from(statuses).where(condition).orderBy(asc(statuses.position));
};

export const listProjectStatuses = async (
  db: DbExecutor,
  userId: string,
  projectIdOrKey: string,
): Promise<StatusRow[]> => {
  const project = await getProject(db, userId, projectIdOrKey);
  return resolveStatuses(db, userId, project);
};

export const resolveStatusTarget = (
  resolvedStatuses: readonly StatusRow[],
  target: StatusTargetInput,
): StatusRow => {
  if (target.statusKey !== undefined && target.statusId !== undefined) {
    throw new DomainError('validation_error', 'Invalid request', 400, {
      issues: [{ path: 'statusKey', message: 'Provide either statusKey or statusId, not both' }],
    });
  }

  if (target.statusKey !== undefined) {
    const found = resolvedStatuses.find((s) => s.key === target.statusKey);
    if (!found) {
      throw new DomainError('validation_error', 'Invalid request', 400, {
        issues: [{ path: 'statusKey', message: 'Status not found in project' }],
      });
    }
    return found;
  }

  if (target.statusId !== undefined) {
    const found = resolvedStatuses.find((s) => s.id === target.statusId);
    if (!found) {
      throw new DomainError('validation_error', 'Invalid request', 400, {
        issues: [{ path: 'statusId', message: 'Status not found in project' }],
      });
    }
    return found;
  }

  const defaultStatus = resolvedStatuses.reduce<StatusRow | undefined>(
    (lowest, current) => (!lowest || current.position < lowest.position ? current : lowest),
    undefined,
  );
  if (!defaultStatus) {
    throw new DomainError('invalid_status_invariant', 'Project has no statuses', 422);
  }
  return defaultStatus;
};

export const listTemplateStatuses = async (db: DbExecutor, userId: string): Promise<StatusRow[]> =>
  loadTemplateStatuses(db, userId);

export const createTemplateStatus = async (
  db: AppDb,
  userId: string,
  input: CreateStatusInput,
): Promise<StatusRow> => {
  const parsed = parseInput(createStatusInputSchema, input);

  return db.transaction(async (tx) => {
    const ent = await getEntitlements(tx, userId);
    assertCapability(ent, 'customStatuses');
    await lockAccount(tx, userId);

    const existing = await loadTemplateStatuses(tx, userId);
    const maxPosition = existing.reduce((max, row) => Math.max(max, row.position), -1);
    const position = maxPosition + 1;

    let created: StatusRow;
    try {
      const [row] = await tx
        .insert(statuses)
        .values({
          userId,
          projectId: null,
          key: parsed.key,
          name: parsed.name,
          category: parsed.category,
          position,
        })
        .returning();
      created = row as StatusRow;
    } catch (err) {
      if (isUniqueViolation(err, 'statuses_user_project_key_unique')) {
        throw new DomainError('conflict', 'A status with this key already exists', 409);
      }
      throw err;
    }

    await appendEvent(tx, {
      userId,
      projectId: null,
      type: 'status.created',
      payload: {
        key: created.key,
        name: created.name,
        category: created.category,
        position: created.position,
      },
    });

    return created;
  });
};

export const updateTemplateStatus = async (
  db: AppDb,
  userId: string,
  idOrKey: string,
  input: UpdateStatusInput,
): Promise<StatusRow> => {
  const parsed = parseInput(updateStatusInputSchema, input);

  return db.transaction(async (tx) => {
    const ent = await getEntitlements(tx, userId);
    assertCapability(ent, 'customStatuses');
    await lockAccount(tx, userId);

    const rows = await loadTemplateStatuses(tx, userId);
    const existing = matchStatus(rows, idOrKey);
    if (!existing) {
      throw new DomainError('not_found', 'Status not found', 404);
    }

    const nextRows = rows.map((row) =>
      row.id === existing.id
        ? {
            ...row,
            name: parsed.name ?? row.name,
            category: parsed.category ?? row.category,
          }
        : row,
    );
    assertStatusInvariants(nextRows);

    const changes: Partial<Pick<StatusRow, 'name' | 'category'>> = {};
    if (parsed.name !== undefined) {
      changes.name = parsed.name;
    }
    if (parsed.category !== undefined) {
      changes.category = parsed.category;
    }

    const [row] = await tx
      .update(statuses)
      .set(changes)
      .where(
        and(eq(statuses.id, existing.id), eq(statuses.userId, userId), isNull(statuses.projectId)),
      )
      .returning();
    const updated = row as StatusRow;

    await appendEvent(tx, {
      userId,
      projectId: null,
      type: 'status.updated',
      payload: {
        key: updated.key,
        ...changes,
      },
    });

    return updated;
  });
};

export const reorderTemplateStatuses = async (
  db: AppDb,
  userId: string,
  input: ReorderStatusesInput,
): Promise<StatusRow[]> => {
  const parsed = parseInput(reorderStatusesInputSchema, input);

  return db.transaction(async (tx) => {
    const ent = await getEntitlements(tx, userId);
    assertCapability(ent, 'customStatuses');
    await lockAccount(tx, userId);

    const rows = await loadTemplateStatuses(tx, userId);
    const seenIds = new Set<string>();
    const ordered: StatusRow[] = [];

    for (const identifier of parsed.statuses) {
      const matched = matchStatus(rows, identifier);
      if (!matched) {
        throw new DomainError('validation_error', 'Invalid request', 400, {
          issues: [{ path: 'statuses', message: `Unknown status: ${identifier}` }],
        });
      }
      if (seenIds.has(matched.id)) {
        throw new DomainError('validation_error', 'Invalid request', 400, {
          issues: [{ path: 'statuses', message: 'Status list contains duplicate entries' }],
        });
      }
      seenIds.add(matched.id);
      ordered.push(matched);
    }

    if (ordered.length !== rows.length) {
      throw new DomainError('validation_error', 'Invalid request', 400, {
        issues: [{ path: 'statuses', message: 'Status list must include every status in scope' }],
      });
    }

    const updatedRows: StatusRow[] = [];
    for (const [position, statusRow] of ordered.entries()) {
      const [updated] = await tx
        .update(statuses)
        .set({ position })
        .where(
          and(
            eq(statuses.id, statusRow.id),
            eq(statuses.userId, userId),
            isNull(statuses.projectId),
          ),
        )
        .returning();
      updatedRows.push(updated as StatusRow);
    }

    await appendEvent(tx, {
      userId,
      projectId: null,
      type: 'status.reordered',
      payload: {
        keys: updatedRows.map((row) => row.key),
      },
    });

    return updatedRows;
  });
};

export const deleteTemplateStatus = async (
  db: AppDb,
  userId: string,
  idOrKey: string,
  input: DeleteStatusInput,
): Promise<void> => {
  const parsed = parseInput(deleteStatusInputSchema, input);

  await db.transaction(async (tx) => {
    const ent = await getEntitlements(tx, userId);
    assertCapability(ent, 'customStatuses');
    await lockAccount(tx, userId);

    const rows = await loadTemplateStatuses(tx, userId);
    const deletedStatus = matchStatus(rows, idOrKey);
    if (!deletedStatus) {
      throw new DomainError('not_found', 'Status not found', 404);
    }

    const targetStatus = matchStatus(rows, parsed.reassignTo);
    if (!targetStatus) {
      throw new DomainError('validation_error', 'Invalid request', 400, {
        issues: [{ path: 'reassignTo', message: 'Reassignment target status not found' }],
      });
    }
    if (targetStatus.id === deletedStatus.id) {
      throw new DomainError('validation_error', 'Invalid request', 400, {
        issues: [
          {
            path: 'reassignTo',
            message: 'Reassignment target must differ from the deleted status',
          },
        ],
      });
    }

    const remaining = rows.filter((row) => row.id !== deletedStatus.id);
    assertStatusInvariants(remaining);

    const now = new Date();
    const itemUpdate: {
      statusId: string;
      updatedAt: Date;
      completedAt?: Date | null;
    } = {
      statusId: targetStatus.id,
      updatedAt: now,
    };
    if ((targetStatus.category === 'done') !== (deletedStatus.category === 'done')) {
      itemUpdate.completedAt = nextCompletedAt(
        deletedStatus.category,
        targetStatus.category,
        null,
        now,
      );
    }

    const inheritingProjectIds = tx
      .select({ id: projects.id })
      .from(projects)
      .where(and(eq(projects.userId, userId), isNull(projects.statusesCustomizedAt)));

    const movedItems = await tx
      .update(items)
      .set(itemUpdate)
      .where(
        and(eq(items.statusId, deletedStatus.id), inArray(items.projectId, inheritingProjectIds)),
      )
      .returning({ id: items.id });

    await tx
      .delete(statuses)
      .where(
        and(
          eq(statuses.id, deletedStatus.id),
          eq(statuses.userId, userId),
          isNull(statuses.projectId),
        ),
      );

    for (const [position, row] of remaining.entries()) {
      if (row.position !== position) {
        await tx
          .update(statuses)
          .set({ position })
          .where(
            and(eq(statuses.id, row.id), eq(statuses.userId, userId), isNull(statuses.projectId)),
          );
      }
    }

    await appendEvent(tx, {
      userId,
      projectId: null,
      type: 'status.deleted',
      payload: {
        key: deletedStatus.key,
        reassignTo: targetStatus.key,
        reassignedItems: movedItems.length,
      },
    });
  });
};
