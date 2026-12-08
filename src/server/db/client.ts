import { getDatabase } from '@netlify/database';
import { drizzle } from 'drizzle-orm/netlify-db';

export const createDb = (connectionString?: string) => {
  const client = getDatabase(connectionString ? { connectionString } : undefined);
  return drizzle({ client });
};

export type AppDb = ReturnType<typeof createDb>;
