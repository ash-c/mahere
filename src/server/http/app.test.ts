import { resolve } from 'node:path';
import { NetlifyDB } from '@netlify/database-dev';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDb, type AppDb } from '../db/client.js';
import { createApp } from './app.js';

const migrationsDir = resolve(process.cwd(), 'netlify/database/migrations');

describe('HTTP API', () => {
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

  it('returns 200 with db ok on GET /api/health when the database is reachable', async () => {
    const app = createApp({ db, env: 'development' });
    const res = await app.request('/api/health');

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toEqual({
      status: 'ok',
      env: 'development',
      db: 'ok',
    });
  });

  it('uses NETLIFY_DB_URL when createDb is called without arguments', async () => {
    const previousUrl = process.env.NETLIFY_DB_URL;
    const localDb = new NetlifyDB({ logger: () => undefined });
    const connectionString = await localDb.start();
    await localDb.applyMigrations(migrationsDir);
    process.env.NETLIFY_DB_URL = connectionString;

    try {
      const envDb = createDb();
      const app = createApp({ db: () => envDb });
      const res = await app.request('/api/health');
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ status: 'ok', db: 'ok' });
      if ('$client' in envDb && 'end' in envDb.$client && typeof envDb.$client.end === 'function') {
        await envDb.$client.end();
      }
    } finally {
      if (previousUrl === undefined) {
        delete process.env.NETLIFY_DB_URL;
      } else {
        process.env.NETLIFY_DB_URL = previousUrl;
      }
      await localDb.stop();
    }
  });

  it('returns 503 with db error on GET /api/health when the database throws', async () => {
    const failingDb = {
      select: () => {
        throw new Error('connection refused');
      },
    } as unknown as AppDb;

    const app = createApp({ db: failingDb, env: 'development' });
    const res = await app.request('/api/health');

    expect(res.status).toBe(503);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toEqual({
      status: 'error',
      env: 'development',
      db: 'error',
    });
  });

  it('returns JSON 404 for unknown /api/v1/* routes', async () => {
    const app = createApp({ db, env: 'development' });
    const res = await app.request('/api/v1/nope');

    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toEqual({
      error: { code: 'not_found', message: 'Not found' },
    });
  });

  it('returns JSON 404 for unknown /api/app/* routes', async () => {
    const app = createApp({ db, env: 'development' });
    const res = await app.request('/api/app/nope');

    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toEqual({
      error: { code: 'not_found', message: 'Not found' },
    });
  });

  it('returns JSON 404 for unknown /api/* routes', async () => {
    const app = createApp({ db, env: 'development' });
    const res = await app.request('/api/unknown');

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: { code: 'not_found', message: 'Not found' },
    });
  });

  it('returns JSON 500 from onError when a handler throws', async () => {
    const app = createApp({ db, env: 'development' });
    app.get('/boom', () => {
      throw new Error('unexpected failure');
    });

    const res = await app.request('/api/boom');

    expect(res.status).toBe(500);
    expect(res.headers.get('content-type')).toContain('application/json');
    expect(await res.json()).toEqual({
      error: { code: 'internal_error', message: 'Internal server error' },
    });
  });
});
