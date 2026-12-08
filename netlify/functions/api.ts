import type { Config } from '@netlify/functions';
import { handle } from 'hono/netlify';
import { createDb, type AppDb } from '../../src/server/db/client.js';
import { createApp } from '../../src/server/http/app.js';

let cachedDb: AppDb | undefined;

const getDb = (): AppDb => {
  if (!cachedDb) {
    cachedDb = createDb();
  }
  return cachedDb;
};

const app = createApp({ db: getDb });

export const config: Config = {
  path: '/api/*',
};

export default handle(app);
