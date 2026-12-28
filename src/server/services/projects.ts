import { and, asc, count, desc, eq, isNotNull, isNull } from 'drizzle-orm';
import type { z } from 'zod';
import {
  createProjectInputSchema,
  updateProjectInputSchema,
  type CreateProjectInput,
  type ListProjectsQuery,
  type Project,
  type UpdateProjectInput,
} from '../../shared/projects.js';
import type { AppDb } from '../db/client.js';
import { isUniqueViolation } from '../db/errors.js';
import type { DbExecutor } from '../db/executor.js';
import { projects } from '../db/schema.js';
import { assertWithinLimit, getEntitlements } from '../entitlements/plans.js';
import { DomainError } from '../errors.js';
import { appendEvent } from './events.js';
import { parseProjectIdentifier } from './identifiers.js';
import { lockAccount } from './locks.js';

export type ProjectRow = typeof projects.$inferSelect;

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

const assertNotLocked = (project: ProjectRow): void => {
  if (project.lockedAt !== null) {
    throw new DomainError('project_locked', 'Project is locked', 403);
  }
};

const findProject = async (
  db: DbExecutor,
  userId: string,
  idOrKey: string,
): Promise<ProjectRow> => {
  const identifier = parseProjectIdentifier(idOrKey);
  const condition =
    identifier.kind === 'id'
      ? and(eq(projects.userId, userId), eq(projects.id, identifier.value))
      : and(eq(projects.userId, userId), eq(projects.key, identifier.value));

  const [row] = await db.select().from(projects).where(condition).limit(1);
  if (!row) {
    throw new DomainError('not_found', 'Project not found', 404);
  }
  return row;
};

export const serializeProject = (row: ProjectRow): Project => ({
  id: row.id,
  key: row.key,
  name: row.name,
  description: row.description,
  archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
  lockedAt: row.lockedAt ? row.lockedAt.toISOString() : null,
  statusesCustomizedAt: row.statusesCustomizedAt ? row.statusesCustomizedAt.toISOString() : null,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

export const listProjects = async (
  db: DbExecutor,
  userId: string,
  options: Partial<ListProjectsQuery> = {},
): Promise<ProjectRow[]> => {
  const archived = options.archived ?? 'active';
  const condition =
    archived === 'active'
      ? and(eq(projects.userId, userId), isNull(projects.archivedAt))
      : archived === 'archived'
        ? and(eq(projects.userId, userId), isNotNull(projects.archivedAt))
        : eq(projects.userId, userId);

  return db
    .select()
    .from(projects)
    .where(condition)
    .orderBy(desc(projects.updatedAt), asc(projects.key));
};

export const getProject = async (
  db: DbExecutor,
  userId: string,
  idOrKey: string,
): Promise<ProjectRow> => findProject(db, userId, idOrKey);

export const createProject = async (
  db: AppDb,
  userId: string,
  input: CreateProjectInput,
): Promise<ProjectRow> => {
  const parsed = parseInput(createProjectInputSchema, input);

  return db.transaction(async (tx) => {
    await lockAccount(tx, userId);

    const ent = await getEntitlements(tx, userId);
    const [countRow] = await tx
      .select({ total: count() })
      .from(projects)
      .where(eq(projects.userId, userId));
    assertWithinLimit(ent, 'maxProjects', countRow?.total ?? 0);

    let created: ProjectRow;
    try {
      const [row] = await tx
        .insert(projects)
        .values({
          userId,
          key: parsed.key,
          name: parsed.name,
          description: parsed.description,
        })
        .returning();
      created = row as ProjectRow;
    } catch (err) {
      if (isUniqueViolation(err, 'projects_user_key_unique')) {
        throw new DomainError('conflict', 'A project with this key already exists', 409);
      }
      throw err;
    }

    await appendEvent(tx, {
      userId,
      projectId: created.id,
      type: 'project.created',
      payload: {
        key: created.key,
        name: created.name,
      },
    });

    return created;
  });
};

export const updateProject = async (
  db: AppDb,
  userId: string,
  idOrKey: string,
  input: UpdateProjectInput,
): Promise<ProjectRow> => {
  const parsed = parseInput(updateProjectInputSchema, input);

  return db.transaction(async (tx) => {
    const existing = await findProject(tx, userId, idOrKey);
    assertNotLocked(existing);

    const changes: Partial<Pick<ProjectRow, 'name' | 'description'>> = {};
    if (parsed.name !== undefined) {
      changes.name = parsed.name;
    }
    if (parsed.description !== undefined) {
      changes.description = parsed.description;
    }

    const [row] = await tx
      .update(projects)
      .set({
        ...changes,
        updatedAt: new Date(),
      })
      .where(and(eq(projects.id, existing.id), eq(projects.userId, userId)))
      .returning();
    const updated = row as ProjectRow;

    await appendEvent(tx, {
      userId,
      projectId: updated.id,
      type: 'project.updated',
      payload: changes,
    });

    return updated;
  });
};

export const archiveProject = async (
  db: AppDb,
  userId: string,
  idOrKey: string,
): Promise<ProjectRow> =>
  db.transaction(async (tx) => {
    const existing = await findProject(tx, userId, idOrKey);
    assertNotLocked(existing);

    const now = new Date();
    const [row] = await tx
      .update(projects)
      .set({
        archivedAt: existing.archivedAt ?? now,
        updatedAt: now,
      })
      .where(and(eq(projects.id, existing.id), eq(projects.userId, userId)))
      .returning();
    const updated = row as ProjectRow;

    await appendEvent(tx, {
      userId,
      projectId: updated.id,
      type: 'project.updated',
      payload: { archived: true },
    });

    return updated;
  });

export const unarchiveProject = async (
  db: AppDb,
  userId: string,
  idOrKey: string,
): Promise<ProjectRow> =>
  db.transaction(async (tx) => {
    const existing = await findProject(tx, userId, idOrKey);
    assertNotLocked(existing);

    const [row] = await tx
      .update(projects)
      .set({
        archivedAt: null,
        updatedAt: new Date(),
      })
      .where(and(eq(projects.id, existing.id), eq(projects.userId, userId)))
      .returning();
    const updated = row as ProjectRow;

    await appendEvent(tx, {
      userId,
      projectId: updated.id,
      type: 'project.updated',
      payload: { archived: false },
    });

    return updated;
  });

export const deleteProject = async (db: AppDb, userId: string, idOrKey: string): Promise<void> => {
  await db.transaction(async (tx) => {
    const existing = await findProject(tx, userId, idOrKey);

    await tx.delete(projects).where(and(eq(projects.id, existing.id), eq(projects.userId, userId)));

    await appendEvent(tx, {
      userId,
      projectId: existing.id,
      type: 'project.deleted',
      payload: {
        key: existing.key,
        name: existing.name,
      },
    });
  });
};
