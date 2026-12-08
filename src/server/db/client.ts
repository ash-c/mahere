import { getDatabase } from '@netlify/database';
import { drizzle as drizzleNeonHttp } from 'drizzle-orm/neon-http';
import { drizzle as drizzleNodePostgres } from 'drizzle-orm/node-postgres';

export const createDb = (connectionString?: string) => {
  const dbConnection = getDatabase(connectionString ? { connectionString } : undefined);
  if (dbConnection.driver === 'serverless') {
    return drizzleNeonHttp({ client: dbConnection.httpClient });
  }
  return drizzleNodePostgres({ client: dbConnection.pool });
};

export type AppDb = ReturnType<typeof createDb>;
