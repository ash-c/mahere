import { resolve } from 'node:path';
import { NetlifyDB } from '@netlify/database-dev';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type AppDb } from './client.js';
import type { DbExecutor } from './executor.js';
import { appMeta } from './schema.js';

const migrationsDir = resolve(process.cwd(), 'netlify/database/migrations');

const upsertAndReadMeta = async (
  executor: DbExecutor,
  key: string,
  value: Record<string, unknown>,
) => {
  await executor.insert(appMeta).values({ key, value }).onConflictDoUpdate({
    target: appMeta.key,
    set: { value },
  });

  await executor
    .update(appMeta)
    .set({ value: { ...value, updated: true } })
    .where(eq(appMeta.key, key));

  const rows = await executor
    .select({ key: appMeta.key, value: appMeta.value })
    .from(appMeta)
    .where(eq(appMeta.key, key))
    .limit(1);

  return rows[0];
};

const deleteMeta = async (executor: DbExecutor, key: string) => {
  await executor.delete(appMeta).where(eq(appMeta.key, key));
};

describe('DbExecutor', () => {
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

  it('accepts both AppDb and transaction tx for select, insert, update, and delete', async () => {
    const directRow = await upsertAndReadMeta(db, 'exec-direct', { via: 'db' });
    expect(directRow).toEqual({ key: 'exec-direct', value: { via: 'db', updated: true } });
    await deleteMeta(db, 'exec-direct');

    const txRow = await db.transaction(async (tx) => {
      const row = await upsertAndReadMeta(tx, 'exec-tx', { via: 'tx' });
      await deleteMeta(tx, 'exec-tx');
      return row;
    });
    expect(txRow).toEqual({ key: 'exec-tx', value: { via: 'tx', updated: true } });
  });
});
