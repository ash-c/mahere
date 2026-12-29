import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError } from 'better-auth/api';
import { emailOTP } from 'better-auth/plugins';
import type { AppDb } from '../db/client.js';
import * as schema from '../db/schema.js';
import type { EmailSender } from '../email/sender.js';
import { DomainError } from '../errors.js';
import { ensureAccountDefaults, userExistsByEmail } from '../services/account-defaults.js';
import {
  assertSignupAllowed,
  AUTH_INTENT_HEADER,
  isSignupAllowed,
  normalizeFirstName,
  parseAuthIntent,
} from '../services/signups.js';

export const ALLOWED_HOSTS = [
  'mahere-dev.netlify.app',
  'mahere-prod.netlify.app',
  '*--mahere-dev.netlify.app',
  'localhost:*',
  'localhost',
] as const;

export const SESSION_EXPIRES_IN = 60 * 60 * 24 * 30;
export const SESSION_UPDATE_AGE = 60 * 60 * 24;
export const SESSION_COOKIE_CACHE_MAX_AGE = 60 * 5;

export interface CreateAuthOptions {
  db: AppDb;
  env: string;
  secret: string;
  sender: EmailSender;
  allowlist?: string;
}

export const createAuth = ({ db, env, secret, sender, allowlist }: CreateAuthOptions) =>
  betterAuth({
    secret,
    basePath: '/api/auth',
    baseURL: {
      allowedHosts: [...ALLOWED_HOSTS],
      protocol: env === 'production' ? 'https' : 'auto',
    },
    database: drizzleAdapter(db, {
      provider: 'pg',
      schema,
    }),
    session: {
      expiresIn: SESSION_EXPIRES_IN,
      updateAge: SESSION_UPDATE_AGE,
      cookieCache: {
        enabled: true,
        maxAge: SESSION_COOKIE_CACHE_MAX_AGE,
      },
    },
    advanced: {
      cookiePrefix: 'mahere',
      ipAddress: {
        ipAddressHeaders: ['x-nf-client-connection-ip'],
      },
    },
    rateLimit: {
      enabled: true,
      storage: 'database',
      customRules: {
        '/email-otp/send-verification-otp': { window: 60, max: 3 },
        '/sign-in/email-otp': { window: 60, max: 5 },
      },
    },
    plugins: [
      emailOTP({
        otpLength: 6,
        expiresIn: 300,
        allowedAttempts: 3,
        storeOTP: 'hashed',
        async sendVerificationOTP({ email, otp, type }, ctx) {
          if (type !== 'sign-in') {
            return;
          }

          const intent = parseAuthIntent(ctx?.headers?.get(AUTH_INTENT_HEADER));
          const exists = await userExistsByEmail(db, email);

          if (!exists) {
            if (intent !== 'sign-up') {
              return;
            }
            const allowed = await isSignupAllowed(db, email, { env, allowlist });
            if (!allowed) {
              return;
            }
            await sender.send({
              to: email,
              subject: 'Your Mahere sign-up code',
              text: `Your Mahere sign-up code is ${otp}. It expires in 5 minutes.`,
            });
            return;
          }

          if (intent === 'sign-up') {
            await sender.send({
              to: email,
              subject: 'Your Mahere sign-in code',
              text: `You already have a Mahere account, use this code to sign in: ${otp}. It expires in 5 minutes.`,
            });
            return;
          }

          await sender.send({
            to: email,
            subject: 'Your Mahere sign-in code',
            text: `Your Mahere sign-in code is ${otp}. It expires in 5 minutes.`,
          });
        },
      }),
    ],
    databaseHooks: {
      user: {
        create: {
          before: async (userData) => {
            try {
              await assertSignupAllowed(db, userData.email, { env, allowlist });
            } catch (err) {
              if (err instanceof DomainError && err.code === 'signups_closed') {
                throw new APIError('FORBIDDEN', {
                  code: err.code,
                  message: err.message,
                });
              }
              throw err;
            }
            const normalizedName = normalizeFirstName(userData.name);
            if (!normalizedName) {
              throw new APIError('BAD_REQUEST', {
                code: 'first_name_required',
                message: 'Please enter your first name to create an account.',
              });
            }
            return { data: { ...userData, name: normalizedName } };
          },
          after: async (createdUser) => {
            await ensureAccountDefaults(db, createdUser.id);
          },
        },
        update: {
          before: async (userData) => {
            if (userData.name === undefined) {
              return { data: userData };
            }
            const normalizedName = normalizeFirstName(userData.name);
            if (!normalizedName) {
              throw new APIError('BAD_REQUEST', {
                code: 'first_name_required',
                message: 'Please enter your first name.',
              });
            }
            return { data: { ...userData, name: normalizedName } };
          },
        },
      },
    },
  });

export type Auth = ReturnType<typeof createAuth>;
