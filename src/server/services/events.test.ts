import { resolve } from 'node:path';
import { NetlifyDB } from '@netlify/database-dev';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type AppDb } from '../db/client.js';
import { itemEvents, user } from '../db/schema.js';
import { ITEM_EVENT_TYPES, appendEvent } from './events.js';

const migrationsDir = resolve(process.cwd(), 'netlify/database/migrations');

describe('events service', () => {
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

  it('exports all expected domain event types', () => {
    expect(ITEM_EVENT_TYPES).toEqual([
      'project.created',
      'project.updated',
      'project.deleted',
      'project.statuses_customized',
      'status.created',
      'status.updated',
      'status.reordered',
      'status.deleted',
      'item.created',
      'item.updated',
      'item.status_changed',
      'item.deleted',
    ]);
  });

  it('appends events inside a transaction, rolls back on failure, and isolates users', async () => {
    const userA = 'events-user-a';
    const userB = 'events-user-b';
    const projectId = '11111111-1111-4111-8111-111111111111';
    const itemId = '22222222-2222-4222-8222-222222222222';

    await db.insert(user).values([
      { id: userA, name: 'User A', email: 'events-a@example.com', emailVerified: true },
      { id: userB, name: 'User B', email: 'events-b@example.com', emailVerified: true },
    ]);

    const committed = await db.transaction(async (tx) => {
      return appendEvent(tx, {
        userId: userA,
        projectId,
        itemId,
        type: 'item.created',
        payload: { ref: 'WEB-1' },
      });
    });

    expect(committed).toMatchObject({
      userId: userA,
      projectId,
      itemId,
      type: 'item.created',
      payload: { ref: 'WEB-1' },
    });

    const minimal = await appendEvent(db, {
      userId: userB,
      type: 'status.created',
    });
    expect(minimal).toMatchObject({
      userId: userB,
      projectId: null,
      itemId: null,
      type: 'status.created',
      payload: {},
    });

    await expect(
      db.transaction(async (tx) => {
        await appendEvent(tx, {
          userId: userA,
          projectId,
          type: 'project.deleted',
        });
        throw new Error('force rollback');
      }),
    ).rejects.toThrow('force rollback');

    const userAEvents = await db.select().from(itemEvents).where(eq(itemEvents.userId, userA));
    expect(userAEvents).toHaveLength(1);
    expect(userAEvents[0]?.type).toBe('item.created');

    const userBEvents = await db.select().from(itemEvents).where(eq(itemEvents.userId, userB));
    expect(userBEvents).toHaveLength(1);
    expect(userBEvents[0]?.type).toBe('status.created');
  });
});
