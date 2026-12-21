import type { AppDb } from './client.js';

export type AppTx = Parameters<Parameters<AppDb['transaction']>[0]>[0];
export type DbExecutor = AppDb | AppTx;
