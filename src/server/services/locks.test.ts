import { resolve } from 'node:path';
import { NetlifyDB } from '@netlify/database-dev';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type AppDb } from '../db/client.js';
import type { DbExecutor } from '../db/executor.js';
import { billingAccounts, statuses, user } from '../db/schema.js';
import { lockAccount } from './locks.js';

const migrationsDir = resolve(process.cwd(), 'netlify/database/migrations');

describe('locks service', () => {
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

  it('seeds missing account defaults before acquiring the row lock and isolates users', async () => {
    const userA = 'locks-user-a';
    const userB = 'locks-user-b';

    await db.insert(user).values([
      { id: userA, name: 'User A', email: 'locks-a@example.com', emailVerified: true },
      { id: userB, name: 'User B', email: 'locks-b@example.com', emailVerified: true },
    ]);

    await db.transaction(async (tx) => {
      await lockAccount(tx, userA);
      await lockAccount(tx, userA);
    });

    const billingA = await db
      .select()
      .from(billingAccounts)
      .where(eq(billingAccounts.userId, userA));
    expect(billingA).toHaveLength(1);

    const statusesA = await db.select().from(statuses).where(eq(statuses.userId, userA));
    expect(statusesA).toHaveLength(5);

    // Cross-user isolation: userB was not seeded or touched by locking userA.
    const billingB = await db
      .select()
      .from(billingAccounts)
      .where(eq(billingAccounts.userId, userB));
    expect(billingB).toHaveLength(0);
  });

  it('executes SELECT ... FROM billing_accounts WHERE user_id = $1 FOR UPDATE and rolls back on failure', async () => {
    const userId = 'locks-rollback-user';
    await db.insert(user).values({
      id: userId,
      name: 'Rollback User',
      email: 'locks-rollback@example.com',
      emailVerified: true,
    });

    const capturedSql: Array<{ sql: string; params: unknown[] }> = [];

    await expect(
      db.transaction(async (tx) => {
        const originalSelect = tx.select.bind(tx);
        const spyTx = new Proxy(tx, {
          get(target, prop, receiver) {
            if (prop === 'select') {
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
                            capturedSql.push(forQb.toSQL());
                            return forQb;
                          },
                        });
                      },
                    });
                  },
                });
              };
            }
            return Reflect.get(target, prop, receiver);
          },
        }) as unknown as DbExecutor;

        await lockAccount(spyTx, userId);
        throw new Error('force rollback');
      }),
    ).rejects.toThrow('force rollback');

    expect(capturedSql).toHaveLength(1);
    expect(capturedSql[0]?.sql.toLowerCase()).toContain('from "billing_accounts"');
    expect(capturedSql[0]?.sql.toLowerCase()).toContain('for update');
    expect(capturedSql[0]?.params).toContain(userId);

    const billingRows = await db
      .select()
      .from(billingAccounts)
      .where(eq(billingAccounts.userId, userId));
    expect(billingRows).toHaveLength(0);
  });
});
