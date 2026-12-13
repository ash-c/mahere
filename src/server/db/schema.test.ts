import { getTableConfig } from 'drizzle-orm/pg-core';
import { describe, expect, it } from 'vitest';
import {
  account,
  billingAccounts,
  rateLimit,
  session,
  statuses,
  user,
  verification,
} from './schema.js';

describe('database schema', () => {
  it('defines cascade FKs to user and nulls-not-distinct unique constraint on statuses', () => {
    expect(getTableConfig(user).name).toBe('user');
    expect(getTableConfig(rateLimit).name).toBe('rate_limit');

    const sessionConfig = getTableConfig(session);
    expect(sessionConfig.indexes).toHaveLength(1);
    expect(sessionConfig.foreignKeys[0]?.onDelete).toBe('cascade');
    expect(sessionConfig.foreignKeys[0]?.reference().foreignTable).toBe(user);

    const accountConfig = getTableConfig(account);
    expect(accountConfig.indexes).toHaveLength(1);
    expect(accountConfig.foreignKeys[0]?.onDelete).toBe('cascade');
    expect(accountConfig.foreignKeys[0]?.reference().foreignTable).toBe(user);

    const verificationConfig = getTableConfig(verification);
    expect(verificationConfig.indexes).toHaveLength(1);

    const statusesConfig = getTableConfig(statuses);
    expect(statusesConfig.foreignKeys[0]?.onDelete).toBe('cascade');
    expect(statusesConfig.foreignKeys[0]?.reference().foreignTable).toBe(user);
    expect(statusesConfig.uniqueConstraints[0]?.nullsNotDistinct).toBe(true);

    const billingConfig = getTableConfig(billingAccounts);
    expect(billingConfig.foreignKeys[0]?.onDelete).toBe('cascade');
    expect(billingConfig.foreignKeys[0]?.reference().foreignTable).toBe(user);
  });
});
