import { healthResponseSchema, type HealthResponse } from '../../shared/health.js';

export const fetchHealth = async (): Promise<HealthResponse> => {
  const response = await fetch('/api/health');
  const body: unknown = await response.json();
  const parsed = healthResponseSchema.parse(body);
  if (!response.ok || parsed.status !== 'ok') {
    throw new Error(`API unhealthy (status ${String(response.status)}, db ${parsed.db})`);
  }
  return parsed;
};
