import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPosthogReporter, type PosthogNodeClient } from './posthog.js';

const mockPostHogInstances: Array<{
  key: string;
  options: Record<string, unknown>;
  captureException: ReturnType<typeof vi.fn>;
  flush: ReturnType<typeof vi.fn>;
}> = [];

vi.mock('posthog-node', () => {
  return {
    PostHog: class MockPostHog {
      captureException = vi.fn();
      flush = vi.fn().mockResolvedValue(undefined);
      constructor(key: string, options: Record<string, unknown>) {
        mockPostHogInstances.push({
          key,
          options,
          captureException: this.captureException,
          flush: this.flush,
        });
      }
    },
  };
});

describe('createPosthogReporter', () => {
  afterEach(() => {
    mockPostHogInstances.length = 0;
    delete process.env.VITE_POSTHOG_ENABLED;
    delete process.env.VITE_POSTHOG_KEY;
  });

  it('returns a no-op reporter when disabled or key is missing', async () => {
    const client: PosthogNodeClient = {
      captureException: vi.fn(),
      flush: vi.fn().mockResolvedValue(undefined),
    };

    const disabledReporter = createPosthogReporter({
      key: 'phc_test',
      enabled: false,
      client,
    });
    disabledReporter.captureException(new Error('ignored'), { distinctId: 'anonymous' });
    await expect(disabledReporter.flush()).resolves.toBeUndefined();

    const keylessReporter = createPosthogReporter({
      enabled: true,
      client,
    });
    keylessReporter.captureException(new Error('ignored'), { distinctId: 'anonymous' });
    await expect(keylessReporter.flush()).resolves.toBeUndefined();

    expect(client.captureException).not.toHaveBeenCalled();
    expect(client.flush).not.toHaveBeenCalled();
    expect(mockPostHogInstances).toHaveLength(0);
  });

  it('delegates captureException and flush to an injected client when enabled', async () => {
    const client: PosthogNodeClient = {
      captureException: vi.fn(),
      flush: vi.fn().mockResolvedValue(undefined),
    };

    const reporter = createPosthogReporter({
      key: 'phc_test',
      enabled: 'true',
      client,
    });

    const err = new Error('boom');
    reporter.captureException(err, {
      distinctId: 'user-1',
      properties: { route: '/api/app/me', method: 'GET' },
    });
    await expect(reporter.flush()).resolves.toBeUndefined();

    expect(client.captureException).toHaveBeenCalledWith(err, {
      distinctId: 'user-1',
      properties: { route: '/api/app/me', method: 'GET' },
    });
    expect(client.flush).toHaveBeenCalledTimes(1);
  });

  it('reads defaults from process.env and constructs PostHog with US host and immediate flush', async () => {
    process.env.VITE_POSTHOG_ENABLED = 'true';
    process.env.VITE_POSTHOG_KEY = 'phc_from_env';

    const reporter = createPosthogReporter();
    const err = new Error('env boom');
    reporter.captureException(err, { distinctId: 'anonymous' });
    await reporter.flush();

    expect(mockPostHogInstances).toHaveLength(1);
    expect(mockPostHogInstances[0]?.key).toBe('phc_from_env');
    expect(mockPostHogInstances[0]?.options).toEqual({
      host: 'https://us.i.posthog.com',
      flushAt: 1,
      flushInterval: 0,
    });
    expect(mockPostHogInstances[0]?.captureException).toHaveBeenCalledWith(err, {
      distinctId: 'anonymous',
      properties: undefined,
    });
    expect(mockPostHogInstances[0]?.flush).toHaveBeenCalledTimes(1);
  });
});
