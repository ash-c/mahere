import { useQuery } from '@tanstack/react-query';
import { emailOTPClient } from 'better-auth/client/plugins';
import { createAuthClient } from 'better-auth/react';
import { AUTH_INTENT_HEADER, type AuthIntent } from '../../shared/auth.js';
import { meResponseSchema, type MeResponse } from '../../shared/me.js';
import { apiFetch } from '../api/client.js';
import { queryKeys } from '../api/queryKeys.js';

export const authClient = createAuthClient({
  plugins: [emailOTPClient()],
  sessionOptions: {
    refetchOnWindowFocus: true,
  },
  fetchOptions: {
    customFetchImpl: (input, init) => globalThis.fetch(input, init),
  },
});

export const sendOtp = (email: string, intent: AuthIntent) =>
  authClient.emailOtp.sendVerificationOtp({
    email: email.trim(),
    type: 'sign-in',
    fetchOptions: {
      headers: {
        [AUTH_INTENT_HEADER]: intent,
      },
    },
  });

export const fetchMe = (): Promise<MeResponse> =>
  apiFetch('/api/app/me', { schema: meResponseSchema });

export const useMe = () =>
  useQuery({
    queryKey: queryKeys.me(),
    queryFn: fetchMe,
    retry: false,
  });
