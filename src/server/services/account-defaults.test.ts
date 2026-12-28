import { resolve } from 'node:path';
import { NetlifyDB } from '@netlify/database-dev';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type AppDb } from '../db/client.js';
import { billingAccounts, statuses, user } from '../db/schema.js';
import {
  DEFAULT_ACCOUNT_STATUSES,
  ensureAccountDefaults,
  getAccountPlan,
  userExistsByEmail,
} from './account-defaults.js';

const migrationsDir = resolve(process.cwd(), 'netlify/database/migrations');

describe('account-defaults service', () => {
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

  it('is idempotent when called twice for the same user', async () => {
    const userId = 'user-idempotent-1';
    await db.insert(user).values({
      id: userId,
      name: 'Test User',
      email: 'idempotent@example.com',
      emailVerified: true,
    });

    await ensureAccountDefaults(db, userId);
    await ensureAccountDefaults(db, userId);

    const statusRows = await db
      .select({
        key: statuses.key,
        name: statuses.name,
        category: statuses.category,
        position: statuses.position,
        projectId: statuses.projectId,
      })
      .from(statuses)
      .where(eq(statuses.userId, userId))
      .orderBy(asc(statuses.position));

    expect(statusRows).toHaveLength(5);
    expect(statusRows).toEqual(
      DEFAULT_ACCOUNT_STATUSES.map((s) => ({
        key: s.key,
        name: s.name,
        category: s.category,
        position: s.position,
        projectId: null,
      })),
    );

    const billingRows = await db
      .select()
      .from(billingAccounts)
      .where(eq(billingAccounts.userId, userId));

    expect(billingRows).toHaveLength(1);
    expect(billingRows[0]).toMatchObject({
      userId,
      plan: 'free',
      source: 'none',
      status: 'active',
    });

    expect(await getAccountPlan(db, userId)).toBe('free');
    expect(await getAccountPlan(db, 'missing-user')).toBe('free');
    expect(await userExistsByEmail(db, 'IDEMPOTENT@example.com')).toBe(true);
    expect(await userExistsByEmail(db, 'nobody@example.com')).toBe(false);
  });

  it('does not resurrect deleted default template statuses once template rows exist', async () => {
    const userId = 'user-no-resurrect';
    await db.insert(user).values({
      id: userId,
      name: 'Test User',
      email: 'no-resurrect@example.com',
      emailVerified: true,
    });

    await ensureAccountDefaults(db, userId);
    await db
      .delete(statuses)
      .where(
        and(eq(statuses.userId, userId), isNull(statuses.projectId), eq(statuses.key, 'backlog')),
      );

    await ensureAccountDefaults(db, userId);

    const remaining = await db
      .select({ key: statuses.key })
      .from(statuses)
      .where(and(eq(statuses.userId, userId), isNull(statuses.projectId)))
      .orderBy(asc(statuses.position));

    expect(remaining.map((r) => r.key)).toEqual(['todo', 'in_progress', 'done', 'cancelled']);
  });
});
