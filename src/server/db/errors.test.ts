import { DrizzleQueryError } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { isUniqueViolation } from './errors.js';

describe('isUniqueViolation', () => {
  it('detects a direct pg 23505 error with or without constraint filtering', () => {
    const err = Object.assign(new Error('duplicate key'), {
      code: '23505',
      constraint: 'projects_user_key_unique',
    });

    expect(isUniqueViolation(err)).toBe(true);
    expect(isUniqueViolation(err, 'projects_user_key_unique')).toBe(true);
    expect(isUniqueViolation(err, 'other_constraint')).toBe(false);
  });

  it('detects a 23505 error wrapped in DrizzleQueryError.cause', () => {
    const pgErr = Object.assign(new Error('duplicate key'), {
      code: '23505',
      constraint: 'statuses_user_project_key_unique',
    });
    const drizzleErr = new DrizzleQueryError('insert into statuses ...', [], pgErr);

    expect(isUniqueViolation(drizzleErr)).toBe(true);
    expect(isUniqueViolation(drizzleErr, 'statuses_user_project_key_unique')).toBe(true);
    expect(isUniqueViolation(drizzleErr, 'projects_user_key_unique')).toBe(false);
  });

  it('returns false for non-unique errors and non-objects', () => {
    const fkErr = Object.assign(new Error('fk violation'), { code: '23503' });
    const wrappedFkErr = new DrizzleQueryError('delete from ...', [], fkErr);

    expect(isUniqueViolation(fkErr)).toBe(false);
    expect(isUniqueViolation(wrappedFkErr)).toBe(false);
    expect(isUniqueViolation(new Error('plain error'))).toBe(false);
    expect(isUniqueViolation(null)).toBe(false);
    expect(isUniqueViolation(undefined)).toBe(false);
    expect(isUniqueViolation('23505')).toBe(false);
  });
});
