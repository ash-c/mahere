import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { errorResponse, jsonResponse, stubFetch } from '../testing/api.js';
import { ApiError, apiFetch, isApiError } from './client.js';
import { getApiErrorMessages } from './errors.js';

const schema = z.object({ id: z.string() });

const catchError = (promise: Promise<unknown>): Promise<unknown> =>
  promise.then(
    () => undefined,
    (err: unknown) => err,
  );

describe('apiFetch', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('parses a successful response and sends no Content-Type without a body', async () => {
    const { fetchMock } = stubFetch({ 'GET /thing': () => jsonResponse({ id: 'a', extra: 1 }) });

    expect(await apiFetch('/thing', { schema })).toEqual({ id: 'a' });
    expect(fetchMock).toHaveBeenCalledWith('/thing', {
      method: 'GET',
      credentials: 'same-origin',
    });
  });

  it('sends a JSON body with a Content-Type', async () => {
    const { fetchMock } = stubFetch({ 'POST /thing': () => jsonResponse({ id: 'a' }, 201) });

    await apiFetch('/thing', { method: 'POST', body: { name: 'x' }, schema });
    expect(fetchMock).toHaveBeenCalledWith('/thing', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: '{"name":"x"}',
    });
  });

  it('returns undefined on 204', async () => {
    stubFetch({ 'DELETE /thing': () => new Response(null, { status: 204 }) });

    expect(await apiFetch('/thing', { method: 'DELETE' })).toBeUndefined();
  });

  it('builds an encoded query string and drops undefined values', async () => {
    const { requests } = stubFetch({ 'GET /thing': () => jsonResponse({ id: 'a' }) });

    await apiFetch('/thing', { query: { q: 'a & b', page: 2, skip: undefined }, schema });
    await apiFetch('/thing', { query: { skip: undefined }, schema });
    expect(requests.map((request) => request.url)).toEqual(['/thing?q=a+%26+b&page=2', '/thing']);
  });

  it('rejects a successful response that does not match the schema', async () => {
    stubFetch({ 'GET /thing': () => jsonResponse({ id: 1 }) });

    await expect(apiFetch('/thing', { schema })).rejects.toBeInstanceOf(z.ZodError);
  });

  it('throws an ApiError with entitlement and issues', async () => {
    const issues = [{ path: 'name', message: 'Name is required' }];
    stubFetch({
      'GET /thing': () =>
        errorResponse(403, {
          code: 'plan_required',
          message: 'Upgrade required',
          entitlement: 'customStatuses',
          issues,
        }),
    });

    const err = await catchError(apiFetch('/thing', { schema }));
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({
      status: 403,
      code: 'plan_required',
      message: 'Upgrade required',
      entitlement: 'customStatuses',
      issues,
    });
    expect(isApiError(err)).toBe(true);
    expect(isApiError(err, 'plan_required')).toBe(true);
    expect(isApiError(err, 'conflict')).toBe(false);
    expect(isApiError(new Error('x'))).toBe(false);
    expect(getApiErrorMessages(err)).toEqual(['Name is required']);
  });

  it.each([
    ['non-JSON', () => new Response('<html>Bad gateway</html>', { status: 502 })],
    ['unrecognised', () => jsonResponse({ message: 'nope' }, 502)],
  ])('falls back to code unknown for a %s error body', async (_label, handler) => {
    stubFetch({ 'GET /thing': handler });

    const err = await catchError(apiFetch('/thing', { schema }));
    expect(err).toMatchObject({
      status: 502,
      code: 'unknown',
      message: 'Request failed (status 502)',
    });
  });

  it('uses generic copy for errors that did not come from the API', () => {
    expect(getApiErrorMessages(new TypeError('Failed to fetch'))).toEqual([
      'Something went wrong. Please try again.',
    ]);
  });
});
