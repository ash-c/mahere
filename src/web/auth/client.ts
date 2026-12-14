import { useQuery } from '@tanstack/react-query';
import { emailOTPClient } from 'better-auth/client/plugins';
import { createAuthClient } from 'better-auth/react';
import { meResponseSchema, type MeResponse } from '../../shared/me.js';

export const authClient = createAuthClient({
  plugins: [emailOTPClient()],
  fetchOptions: {
    customFetchImpl: (input, init) => globalThis.fetch(input, init),
  },
});

export const fetchMe = async (): Promise<MeResponse> => {
  const response = await fetch('/api/app/me', {
    credentials: 'same-origin',
  });
  if (!response.ok) {
    throw new Error(`Failed to load account (status ${String(response.status)})`);
  }
  const body: unknown = await response.json();
  return meResponseSchema.parse(body);
};

export const useMe = () =>
  useQuery({
    queryKey: ['app', 'me'],
    queryFn: fetchMe,
    retry: false,
  });
