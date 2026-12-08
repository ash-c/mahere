import { afterEach, describe, expect, it } from 'vitest';
import { createDb } from './client.js';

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

  it('uses drizzle-orm/neon-http when NETLIFY_DB_DRIVER is serverless', () => {
    process.env.NETLIFY_DB_DRIVER = 'serverless';
    process.env.NETLIFY_DB_URL = 'postgresql://user:pass@ep-example.us-east-1.aws.neon.tech/neondb';

    const db = createDb();

    expect(typeof db.$client).toBe('function');
  });
});
