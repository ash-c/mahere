import { posthog, type PostHog, type PostHogConfig } from 'posthog-js';

export const RECORDING_PAUSED_ROUTES = ['/sign-in', '/sign-up'] as const;

export interface PosthogEnv {
  VITE_POSTHOG_ENABLED?: string;
  VITE_POSTHOG_KEY?: string;
}

export const buildPosthogConfig = (): Partial<PostHogConfig> => ({
  api_host: '/ingest',
  ui_host: 'https://us.posthog.com',
  persistence: 'localStorage+cookie',
  capture_pageview: 'history_change',
  capture_exceptions: true,
  person_profiles: 'identified_only',
  session_recording: {
    maskAllInputs: true,
    maskTextSelector: '*',
    recordHeaders: false,
    recordBody: false,
  },
});

export const initPosthog = (
  env: PosthogEnv = import.meta.env,
  factory: typeof posthog.init = posthog.init.bind(posthog),
): PostHog | null => {
  if (env.VITE_POSTHOG_ENABLED !== 'true' || !env.VITE_POSTHOG_KEY) {
    return null;
  }
  return factory(env.VITE_POSTHOG_KEY, buildPosthogConfig());
};

export const isRecordingPausedRoute = (pathname: string): boolean =>
  RECORDING_PAUSED_ROUTES.some((route) => pathname === route || pathname.startsWith(`${route}/`));

export const syncRecordingForRoute = (pathname: string): void => {
  if (isRecordingPausedRoute(pathname)) {
    posthog.stopSessionRecording();
  } else {
    posthog.startSessionRecording();
  }
};

export const identifyUser = (id: string, plan: string): void => {
  posthog.identify(id, { plan });
};

export const resetPosthog = (): void => {
  posthog.reset();
};

export const captureClientException = (err: unknown): void => {
  posthog.captureException(err);
};

export const setCaptureOptOut = (optedOut: boolean): void => {
  if (optedOut) {
    posthog.opt_out_capturing();
  } else {
    posthog.opt_in_capturing();
  }
};

export const hasOptedOutOfCapture = (): boolean => posthog.has_opted_out_capturing();
