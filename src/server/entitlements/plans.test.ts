import { resolve } from 'node:path';
import { NetlifyDB } from '@netlify/database-dev';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type AppDb } from '../db/client.js';
import { billingAccounts, user } from '../db/schema.js';
import { DomainError } from '../errors.js';
import { ensureAccountDefaults } from '../services/account-defaults.js';
import { PLANS, assertCapability, assertWithinLimit, getEntitlements } from './plans.js';

const migrationsDir = resolve(process.cwd(), 'netlify/database/migrations');

describe('entitlements / plans', () => {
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

  it('defines Free and Pro plan limits', () => {
    expect(PLANS.free).toEqual({
      maxProjects: 3,
      customStatuses: false,
      maxWebhooks: 0,
      maxApiKeys: 1,
      apiRatePerMinute: 60,
    });
    expect(PLANS.pro).toEqual({
      maxProjects: null,
      customStatuses: true,
      maxWebhooks: 20,
      maxApiKeys: 10,
      apiRatePerMinute: 600,
    });
  });

  it('reads Free vs Pro entitlements per user from billing_accounts', async () => {
    const userA = 'plans-user-a';
    const userB = 'plans-user-b';

    await db.insert(user).values([
      { id: userA, name: 'User A', email: 'plans-a@example.com', emailVerified: true },
      { id: userB, name: 'User B', email: 'plans-b@example.com', emailVerified: true },
    ]);

    await ensureAccountDefaults(db, userA);
    await ensureAccountDefaults(db, userB);

    const freeA = await getEntitlements(db, userA);
    expect(freeA).toEqual({ plan: 'free', limits: PLANS.free });

    await db.update(billingAccounts).set({ plan: 'pro' }).where(eq(billingAccounts.userId, userA));

    const proA = await db.transaction((tx) => getEntitlements(tx, userA));
    expect(proA).toEqual({ plan: 'pro', limits: PLANS.pro });

    // Cross-user isolation: user B remains Free.
    const freeB = await getEntitlements(db, userB);
    expect(freeB).toEqual({ plan: 'free', limits: PLANS.free });
  });

  it('enforces boolean capabilities and numeric/unlimited limits', () => {
    const freeEnt = { plan: 'free' as const, limits: PLANS.free };
    const proEnt = { plan: 'pro' as const, limits: PLANS.pro };

    expect(() => assertCapability(freeEnt, 'customStatuses')).toThrowError(DomainError);
    try {
      assertCapability(freeEnt, 'customStatuses');
    } catch (err) {
      expect(err).toBeInstanceOf(DomainError);
      expect((err as DomainError).code).toBe('plan_required');
      expect((err as DomainError).status).toBe(403);
      expect((err as DomainError).details).toEqual({ entitlement: 'customStatuses' });
    }

    expect(() => assertCapability(proEnt, 'customStatuses')).not.toThrow();

    expect(() => assertWithinLimit(freeEnt, 'maxProjects', 0)).not.toThrow();
    expect(() => assertWithinLimit(freeEnt, 'maxProjects', 2)).not.toThrow();
    expect(() => assertWithinLimit(freeEnt, 'maxProjects', 3)).toThrowError(DomainError);
    try {
      assertWithinLimit(freeEnt, 'maxProjects', 3);
    } catch (err) {
      expect(err).toBeInstanceOf(DomainError);
      expect((err as DomainError).code).toBe('plan_required');
      expect((err as DomainError).status).toBe(403);
      expect((err as DomainError).details).toEqual({ entitlement: 'maxProjects' });
    }

    expect(() => assertWithinLimit(proEnt, 'maxProjects', 500)).not.toThrow();
  });
});
