import { and, asc, eq, isNull } from 'drizzle-orm';
import type { Status } from '../../shared/statuses.js';
import type { DbExecutor } from '../db/executor.js';
import { statuses } from '../db/schema.js';
import { DomainError } from '../errors.js';
import { getProject, type ProjectRow } from './projects.js';

export type StatusRow = typeof statuses.$inferSelect;

export interface StatusTargetInput {
  statusKey?: string;
  statusId?: string;
}

export const serializeStatus = (row: StatusRow): Status => ({
  id: row.id,
  key: row.key,
  name: row.name,
  category: row.category,
  position: row.position,
});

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
