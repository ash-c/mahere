import { afterEach, describe, expect, it, vi } from 'vitest';
import { posthog } from 'posthog-js';
import {
  buildPosthogConfig,
  captureClientException,
  hasOptedOutOfCapture,
  identifyUser,
  initPosthog,
  isRecordingPausedRoute,
  RECORDING_PAUSED_ROUTES,
  resetPosthog,
  setCaptureOptOut,
  syncRecordingForRoute,
} from './posthog.js';

vi.mock('posthog-js', () => ({
  posthog: {
    init: vi.fn(),
    identify: vi.fn(),
    reset: vi.fn(),
    captureException: vi.fn(),
    opt_out_capturing: vi.fn(),
    opt_in_capturing: vi.fn(),
    has_opted_out_capturing: vi.fn(() => false),
    stopSessionRecording: vi.fn(),
    startSessionRecording: vi.fn(),
  },
}));

describe('web PostHog observability', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('builds a privacy-safe config with full replay masking and /ingest proxy', () => {
    const config = buildPosthogConfig();

    expect(config.api_host).toBe('/ingest');
    expect(config.ui_host).toBe('https://us.posthog.com');
    expect(config.persistence).toBe('localStorage+cookie');
    expect(config.capture_pageview).toBe('history_change');
    expect(config.capture_exceptions).toBe(true);
    expect(config.person_profiles).toBe('identified_only');
    expect(config.session_recording).toEqual({
      maskAllInputs: true,
      maskTextSelector: '*',
      recordHeaders: false,
      recordBody: false,
    });
  });

  it('no-ops initPosthog when disabled or missing key, and initializes when enabled', () => {
    const factory = vi.fn(() => posthog);

    expect(
      initPosthog({ VITE_POSTHOG_ENABLED: 'false', VITE_POSTHOG_KEY: 'phc_123' }, factory),
    ).toBe(null);
    expect(initPosthog({ VITE_POSTHOG_ENABLED: 'true' }, factory)).toBe(null);
    expect(initPosthog({}, factory)).toBe(null);
    expect(factory).not.toHaveBeenCalled();

    const client = initPosthog(
      { VITE_POSTHOG_ENABLED: 'true', VITE_POSTHOG_KEY: 'phc_123' },
      factory,
    );
    expect(client).toBe(posthog);
    expect(factory).toHaveBeenCalledWith('phc_123', buildPosthogConfig());
  });

  it('pauses session recording on /sign-in and /sign-up and resumes on other routes', () => {
    expect(RECORDING_PAUSED_ROUTES).toContain('/sign-in');
    expect(RECORDING_PAUSED_ROUTES).toContain('/sign-up');
    expect(isRecordingPausedRoute('/sign-in')).toBe(true);
    expect(isRecordingPausedRoute('/sign-in/verify')).toBe(true);
    expect(isRecordingPausedRoute('/sign-up')).toBe(true);
    expect(isRecordingPausedRoute('/sign-up/verify')).toBe(true);
    expect(isRecordingPausedRoute('/app')).toBe(false);
    expect(isRecordingPausedRoute('/')).toBe(false);

    syncRecordingForRoute('/sign-in');
    expect(posthog.stopSessionRecording).toHaveBeenCalledTimes(1);
    expect(posthog.startSessionRecording).not.toHaveBeenCalled();

    syncRecordingForRoute('/sign-up');
    expect(posthog.stopSessionRecording).toHaveBeenCalledTimes(2);

    syncRecordingForRoute('/app');
    expect(posthog.startSessionRecording).toHaveBeenCalledTimes(1);
  });

  it('delegates identify, reset, captureException, and opt-out helpers to posthog-js', () => {
    identifyUser('user-1', 'free');
    expect(posthog.identify).toHaveBeenCalledWith('user-1', { plan: 'free' });

    resetPosthog();
    expect(posthog.reset).toHaveBeenCalledTimes(1);

    const err = new Error('client boom');
    captureClientException(err);
    expect(posthog.captureException).toHaveBeenCalledWith(err);

    setCaptureOptOut(true);
    expect(posthog.opt_out_capturing).toHaveBeenCalledTimes(1);

    setCaptureOptOut(false);
    expect(posthog.opt_in_capturing).toHaveBeenCalledTimes(1);

    vi.mocked(posthog.has_opted_out_capturing).mockReturnValueOnce(true);
    expect(hasOptedOutOfCapture()).toBe(true);
  });
});
