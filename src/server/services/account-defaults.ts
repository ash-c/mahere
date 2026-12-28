import { and, eq, isNull } from 'drizzle-orm';
import type { AppDb } from '../db/client.js';
import type { DbExecutor } from '../db/executor.js';
import { billingAccounts, statuses, user } from '../db/schema.js';

export const DEFAULT_ACCOUNT_STATUSES = [
  { key: 'backlog', name: 'Backlog', category: 'backlog', position: 0 },
  { key: 'todo', name: 'Todo', category: 'unstarted', position: 1 },
  { key: 'in_progress', name: 'In Progress', category: 'started', position: 2 },
  { key: 'done', name: 'Done', category: 'done', position: 3 },
  { key: 'cancelled', name: 'Cancelled', category: 'cancelled', position: 4 },
] as const;

export const ensureAccountDefaults = async (db: DbExecutor, userId: string): Promise<void> => {
  await db
    .insert(billingAccounts)
    .values({
      userId,
    })
    .onConflictDoNothing();

  const existingTemplate = await db
    .select({ id: statuses.id })
    .from(statuses)
    .where(and(eq(statuses.userId, userId), isNull(statuses.projectId)))
    .limit(1);

  if (existingTemplate.length === 0) {
    await db
      .insert(statuses)
      .values(
        DEFAULT_ACCOUNT_STATUSES.map((status) => ({
          userId,
          projectId: null,
          key: status.key,
          name: status.name,
          category: status.category,
          position: status.position,
        })),
      )
      .onConflictDoNothing();
  }
};

export const getAccountPlan = async (db: DbExecutor, userId: string): Promise<'free' | 'pro'> => {
  const rows = await db
    .select({ plan: billingAccounts.plan })
    .from(billingAccounts)
    .where(eq(billingAccounts.userId, userId))
    .limit(1);

  return rows[0]?.plan ?? 'free';
};

export const userExistsByEmail = async (db: AppDb, email: string): Promise<boolean> => {
  const normalizedEmail = email.trim().toLowerCase();
  const rows = await db
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, normalizedEmail))
    .limit(1);

  return rows.length > 0;
};
