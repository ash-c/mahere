import { PostHog } from 'posthog-node';

export interface ExceptionReporter {
  captureException(
    err: Error,
    opts: { distinctId: string; properties?: Record<string, unknown> },
  ): void;
  flush(): Promise<void>;
}

export type PosthogNodeClient = Pick<PostHog, 'captureException' | 'flush'>;

export interface CreatePosthogReporterOptions {
  key?: string;
  enabled?: boolean | string;
  client?: PosthogNodeClient;
}

const createNoopReporter = (): ExceptionReporter => ({
  captureException: () => undefined,
  flush: async () => undefined,
});

export const createPosthogReporter = ({
  key,
  enabled,
  client,
}: CreatePosthogReporterOptions = {}): ExceptionReporter => {
  const isEnabled =
    typeof enabled === 'boolean'
      ? enabled
      : (enabled ?? process.env.VITE_POSTHOG_ENABLED) === 'true';
  const resolvedKey = key ?? process.env.VITE_POSTHOG_KEY;

  if (!isEnabled || !resolvedKey) {
    return createNoopReporter();
  }

  const posthogClient: PosthogNodeClient =
    client ??
    new PostHog(resolvedKey, {
      host: 'https://us.i.posthog.com',
      flushAt: 1,
      flushInterval: 0,
    });

  return {
    captureException: (err, opts) => {
      posthogClient.captureException(err, {
        distinctId: opts.distinctId,
        properties: opts.properties,
      });
    },
    flush: async () => {
      await posthogClient.flush();
    },
  };
};
