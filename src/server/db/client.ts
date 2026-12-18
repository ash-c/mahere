import { getDatabase } from '@netlify/database';
import { drizzle as drizzleNeonServerless } from 'drizzle-orm/neon-serverless';
import { drizzle as drizzleNodePostgres } from 'drizzle-orm/node-postgres';

export const createDb = (connectionString?: string) => {
  const dbConnection = getDatabase(connectionString ? { connectionString } : undefined);
  dbConnection.pool.on('error', (err: Error) => {
    console.error('[mahere:db] idle client error', err);
  });
  if (dbConnection.driver === 'serverless') {
    return drizzleNeonServerless({ client: dbConnection.pool });
  }
  return drizzleNodePostgres({ client: dbConnection.pool });
};

export type AppDb = ReturnType<typeof createDb>;
