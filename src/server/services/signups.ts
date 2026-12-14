import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { AppDb } from '../db/client.js';
import { appMeta } from '../db/schema.js';
import { DomainError } from '../errors.js';

export type SignupMode = 'open' | 'closed';

export interface SignupGateOptions {
  env: string;
  allowlist?: string | ReadonlySet<string>;
}

const signupPolicySchema = z.object({
  mode: z.enum(['open', 'closed']),
});

export const parseSignupAllowlist = (raw?: string): Set<string> => {
  if (!raw) {
    return new Set();
  }
  const emails = raw
    .split(',')
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);
  return new Set(emails);
};

export const getSignupPolicy = async (db: AppDb, env: string): Promise<SignupMode> => {
  const rows = await db
    .select({ value: appMeta.value })
    .from(appMeta)
    .where(eq(appMeta.key, 'signups'))
    .limit(1);

  const row = rows[0];
  if (row) {
    const parsed = signupPolicySchema.safeParse(row.value);
    if (parsed.success) {
      return parsed.data.mode;
    }
  }

  return env === 'production' ? 'closed' : 'open';
};

export const isSignupAllowed = async (
  db: AppDb,
  email: string,
  { env, allowlist }: SignupGateOptions,
): Promise<boolean> => {
  const normalizedEmail = email.trim().toLowerCase();
  const allowedSet =
    typeof allowlist === 'string' || allowlist === undefined
      ? parseSignupAllowlist(allowlist)
      : allowlist;

  if (allowedSet.has(normalizedEmail)) {
    return true;
  }

  const mode = await getSignupPolicy(db, env);
  return mode === 'open';
};

export const assertSignupAllowed = async (
  db: AppDb,
  email: string,
  options: SignupGateOptions,
): Promise<void> => {
  const allowed = await isSignupAllowed(db, email, options);
  if (!allowed) {
    throw new DomainError('signups_closed', 'Sign-ups are currently closed.', 403);
  }
};
