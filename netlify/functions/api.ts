import type { Config } from '@netlify/functions';
import { handle } from '@hono/netlify';
import { createDb, type AppDb } from '../../src/server/db/client.js';
import { createConsoleSender } from '../../src/server/email/sender.js';
import { createApp } from '../../src/server/http/app.js';

let cachedDb: AppDb | undefined;

const getDb = (): AppDb => {
  if (!cachedDb) {
    cachedDb = createDb();
  }
  return cachedDb;
};

const app = createApp({
  db: getDb,
  auth: {
    secret: process.env.BETTER_AUTH_SECRET,
    allowlist: process.env.MAHERE_SIGNUP_ALLOWLIST,
    sender: createConsoleSender(),
  },
  observability: {
    key: process.env.VITE_POSTHOG_KEY,
    enabled: process.env.VITE_POSTHOG_ENABLED,
  },
});

export const config: Config = {
  path: '/api/*',
};

export default handle(app);
