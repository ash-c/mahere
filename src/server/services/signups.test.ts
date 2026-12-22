import { resolve } from 'node:path';
import { NetlifyDB } from '@netlify/database-dev';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDb, type AppDb } from '../db/client.js';
import { appMeta } from '../db/schema.js';
import { DomainError } from '../errors.js';
import {
  assertSignupAllowed,
  FIRST_NAME_MAX_LENGTH,
  getSignupPolicy,
  isSignupAllowed,
  normalizeFirstName,
  parseAuthIntent,
  parseSignupAllowlist,
} from './signups.js';

const migrationsDir = resolve(process.cwd(), 'netlify/database/migrations');

describe('signups service', () => {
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

  beforeEach(async () => {
    await db.delete(appMeta).where(eq(appMeta.key, 'signups'));
  });

  it('parses comma-separated allowlists case-insensitively and ignores blanks', () => {
    expect(parseSignupAllowlist(undefined)).toEqual(new Set());
    expect(parseSignupAllowlist('')).toEqual(new Set());
    expect(parseSignupAllowlist(' Ash@Example.com , , other@test.dev ')).toEqual(
      new Set(['ash@example.com', 'other@test.dev']),
    );
  });

  it('defaults to open outside production and closed in production', async () => {
    expect(await getSignupPolicy(db, 'development')).toBe('open');
    expect(await getSignupPolicy(db, 'production')).toBe('closed');
  });

  it('honours app_meta signups override and falls back on malformed values', async () => {
    await db.insert(appMeta).values({ key: 'signups', value: { mode: 'closed' } });
    expect(await getSignupPolicy(db, 'development')).toBe('closed');

    await db
      .update(appMeta)
      .set({ value: { mode: 'open' } })
      .where(eq(appMeta.key, 'signups'));
    expect(await getSignupPolicy(db, 'production')).toBe('open');

    await db
      .update(appMeta)
      .set({ value: { mode: 'invalid' } })
      .where(eq(appMeta.key, 'signups'));
    expect(await getSignupPolicy(db, 'production')).toBe('closed');
  });

  it('allows allowlisted emails even when closed and throws DomainError otherwise', async () => {
    expect(
      await isSignupAllowed(db, 'ASH@example.com', {
        env: 'production',
        allowlist: 'ash@example.com',
      }),
    ).toBe(true);

    expect(
      await isSignupAllowed(db, 'ash@example.com', {
        env: 'production',
        allowlist: new Set(['ash@example.com']),
      }),
    ).toBe(true);

    await expect(
      assertSignupAllowed(db, 'stranger@example.com', {
        env: 'production',
        allowlist: 'ash@example.com',
      }),
    ).rejects.toMatchObject({
      name: 'DomainError',
      code: 'signups_closed',
      status: 403,
    } satisfies Partial<DomainError>);
  });

  it('parses auth intent headers with sign-in as the safe default', () => {
    expect(parseAuthIntent('sign-up')).toBe('sign-up');
    expect(parseAuthIntent('  SIGN-UP  ')).toBe('sign-up');
    expect(parseAuthIntent('sign-in')).toBe('sign-in');
    expect(parseAuthIntent(null)).toBe('sign-in');
    expect(parseAuthIntent(undefined)).toBe('sign-in');
    expect(parseAuthIntent('')).toBe('sign-in');
    expect(parseAuthIntent('register')).toBe('sign-in');
  });

  it('normalizes and validates first names', () => {
    expect(normalizeFirstName('  Ash  ')).toBe('Ash');
    expect(normalizeFirstName('A')).toBe('A');
    expect(normalizeFirstName('a'.repeat(FIRST_NAME_MAX_LENGTH))).toBe(
      'a'.repeat(FIRST_NAME_MAX_LENGTH),
    );
    expect(normalizeFirstName('a'.repeat(FIRST_NAME_MAX_LENGTH + 1))).toBe(null);
    expect(normalizeFirstName('')).toBe(null);
    expect(normalizeFirstName('   ')).toBe(null);
    expect(normalizeFirstName('Ash\x00')).toBe(null);
    expect(normalizeFirstName('Ash\nCrockett')).toBe(null);
    expect(normalizeFirstName('Ash\tC')).toBe(null);
    expect(normalizeFirstName(null)).toBe(null);
    expect(normalizeFirstName(undefined)).toBe(null);
    expect(normalizeFirstName(42)).toBe(null);
    expect(normalizeFirstName({})).toBe(null);
  });
});
