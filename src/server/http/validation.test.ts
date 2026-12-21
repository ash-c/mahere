import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { apiErrorSchema } from '../../shared/errors.js';
import { DomainError } from '../errors.js';
import { parseBody, parseQuery } from './validation.js';

const createValidationTestApp = () => {
  const app = new Hono();
  app.onError((err, c) => {
    if (err instanceof DomainError) {
      return c.json(
        { error: { code: err.code, message: err.message, ...err.details } },
        err.status,
      );
    }
    return c.json({ error: { code: 'internal_error', message: 'Internal server error' } }, 500);
  });

  const bodySchema = z.object({
    name: z.string().min(1),
    nested: z
      .object({
        count: z.number().int().positive(),
      })
      .optional(),
  });

  const querySchema = z.object({
    archived: z.enum(['active', 'archived', 'all']).default('active'),
    priority: z.coerce.number().int().min(0).max(4).optional(),
  });

  app.post('/items', async (c) => {
    const data = await parseBody(c, bodySchema);
    return c.json(data, 200);
  });

  app.get('/items', (c) => {
    const data = parseQuery(c, querySchema);
    return c.json(data, 200);
  });

  return app;
};

describe('HTTP validation helpers', () => {
  it('parses valid JSON bodies', async () => {
    const app = createValidationTestApp();
    const res = await app.request('/items', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Build API', nested: { count: 2 } }),
    });

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ name: 'Build API', nested: { count: 2 } });
  });

  it('returns 400 validation_error for invalid JSON bodies', async () => {
    const app = createValidationTestApp();
    const res = await app.request('/items', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{not-json',
    });

    expect(res.status).toBe(400);
    const json = await res.json();
    expect(apiErrorSchema.parse(json)).toEqual({
      error: {
        code: 'validation_error',
        message: 'Invalid request',
        issues: [{ path: '', message: 'Invalid JSON body' }],
      },
    });
  });

  it('returns 400 validation_error with formatted nested paths for invalid body schema', async () => {
    const app = createValidationTestApp();
    const res = await app.request('/items', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: '', nested: { count: -1 } }),
    });

    expect(res.status).toBe(400);
    const parsed = apiErrorSchema.parse(await res.json());
    expect(parsed.error.code).toBe('validation_error');
    expect(parsed.error.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'name' }),
        expect.objectContaining({ path: 'nested.count' }),
      ]),
    );
  });

  it('parses valid query parameters and applies defaults', async () => {
    const app = createValidationTestApp();
    const res = await app.request('/items?priority=3');

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ archived: 'active', priority: 3 });
  });

  it('returns 400 validation_error for invalid query parameters', async () => {
    const app = createValidationTestApp();
    const res = await app.request('/items?archived=bogus&priority=9');

    expect(res.status).toBe(400);
    const parsed = apiErrorSchema.parse(await res.json());
    expect(parsed.error.code).toBe('validation_error');
    expect(parsed.error.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: 'archived' }),
        expect.objectContaining({ path: 'priority' }),
      ]),
    );
  });
});
