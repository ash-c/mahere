import { resolve } from 'node:path';
import { NetlifyDB } from '@netlify/database-dev';
import { eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createDb, type AppDb } from './client.js';
import { appMeta } from './schema.js';

const migrationsDir = resolve(process.cwd(), 'netlify/database/migrations');

describe('createDb', () => {
  const previousDriver = process.env.NETLIFY_DB_DRIVER;
  const previousUrl = process.env.NETLIFY_DB_URL;

  afterEach(() => {
    if (previousDriver === undefined) {
      delete process.env.NETLIFY_DB_DRIVER;
    } else {
      process.env.NETLIFY_DB_DRIVER = previousDriver;
    }
    if (previousUrl === undefined) {
      delete process.env.NETLIFY_DB_URL;
    } else {
      process.env.NETLIFY_DB_URL = previousUrl;
    }
  });

  it('uses drizzle-orm/neon-serverless backed by a Pool with an error listener when NETLIFY_DB_DRIVER is serverless', async () => {
    process.env.NETLIFY_DB_DRIVER = 'serverless';
    process.env.NETLIFY_DB_URL = 'postgresql://user:pass@ep-example.us-east-1.aws.neon.tech/neondb';

    const db = createDb();

    expect(typeof db.$client.connect).toBe('function');
    expect(typeof db.$client.end).toBe('function');
    expect(db.$client.listenerCount('error')).toBe(1);

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const idleErr = new Error('idle disconnect');
      db.$client.emit('error', idleErr);
      expect(errorSpy).toHaveBeenCalledWith('[mahere:db] idle client error', idleErr);
    } finally {
      errorSpy.mockRestore();
      await db.$client.end();
    }
  });
});

describe('createDb (server driver / transactions)', () => {
  let netlifyDb: NetlifyDB;
  let db: AppDb;

  beforeAll(async () => {
    netlifyDb = new NetlifyDB({ logger: () => undefined });
    const connectionString = await netlifyDb.start();
    await netlifyDb.applyMigrations(migrationsDir);
    db = createDb(connectionString);
  });

  afterAll(async () => {
    await db.$client.end();
    await netlifyDb.stop();
  });

  beforeEach(async () => {
    await db.delete(appMeta).where(eq(appMeta.key, 'tx_commit_test'));
    await db.delete(appMeta).where(eq(appMeta.key, 'tx_rollback_test'));
  });

  it('attaches one error listener to the server-branch pool', () => {
    expect(db.$client.listenerCount('error')).toBe(1);
  });

  it('commits writes inside db.transaction', async () => {
    await db.transaction(async (tx) => {
      await tx.insert(appMeta).values({ key: 'tx_commit_test', value: { committed: true } });
    });

    const rows = await db.select().from(appMeta).where(eq(appMeta.key, 'tx_commit_test'));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.value).toEqual({ committed: true });
  });

  it('rolls back writes when db.transaction throws', async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.insert(appMeta).values({ key: 'tx_rollback_test', value: { committed: false } });
        throw new Error('force rollback');
      }),
    ).rejects.toThrow('force rollback');

    const rows = await db.select().from(appMeta).where(eq(appMeta.key, 'tx_rollback_test'));
    expect(rows).toHaveLength(0);
  });
});
