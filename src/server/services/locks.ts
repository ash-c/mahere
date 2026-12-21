import { eq, sql } from 'drizzle-orm';
import type { DbExecutor } from '../db/executor.js';
import { billingAccounts } from '../db/schema.js';
import { ensureAccountDefaults } from './account-defaults.js';

export const lockAccount = async (tx: DbExecutor, userId: string): Promise<void> => {
  await ensureAccountDefaults(tx, userId);
  await tx
    .select({ locked: sql<number>`1` })
    .from(billingAccounts)
    .where(eq(billingAccounts.userId, userId))
    .for('update');
};
