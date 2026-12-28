import { resolve } from 'node:path';
import { NetlifyDB } from '@netlify/database-dev';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { statusSchema } from '../../shared/statuses.js';
import { createDb, type AppDb } from '../db/client.js';
import { projects, statuses, user } from '../db/schema.js';
import { DomainError } from '../errors.js';
import { createProject } from './projects.js';
import {
  listProjectStatuses,
  resolveStatuses,
  resolveStatusTarget,
  serializeStatus,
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

describe('statuses service (read-only)', () => {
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

    // Out-of-order input still picks lowest position
    const reversed = [...resolved].reverse();
    expect(resolveStatusTarget(reversed, {}).key).toBe('backlog');

    const byKey = resolveStatusTarget(resolved, { statusKey: 'done' });
    expect(byKey.category).toBe('done');

    const byId = resolveStatusTarget(resolved, { statusId: byKey.id });
    expect(byId.key).toBe('done');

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

  it('enforces cross-user isolation on listProjectStatuses', async () => {
    const ownerId = 'status-iso-owner';
    const otherId = 'status-iso-other';
    await seedUser(ownerId, 'status-iso-owner@example.com');
    await seedUser(otherId, 'status-iso-other@example.com');

    const project = await createProject(db, ownerId, { key: 'ISO', name: 'Isolated' });

    await expectDomainError(() => listProjectStatuses(db, otherId, project.id), 'not_found', 404);
    await expectDomainError(() => listProjectStatuses(db, otherId, 'ISO'), 'not_found', 404);
  });
});
