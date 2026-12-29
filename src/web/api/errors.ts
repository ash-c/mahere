import { isApiError } from './client.js';

export const getApiErrorMessages = (err: unknown): string[] => {
  if (!isApiError(err)) {
    return ['Something went wrong. Please try again.'];
  }
  return err.issues?.length ? err.issues.map((issue) => issue.message) : [err.message];
};
