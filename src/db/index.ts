import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { env } from '../config/env.js';
import * as schema from './schema/index.js';

// Disable prepared statements for compatibility with Supabase transaction pooling (port 6543).
const queryClient = postgres(env.DATABASE_URL, {
  prepare: false,
  max: 10,
});

export const db = drizzle(queryClient, { schema });

export interface DatabaseHealth {
  latencyMs: number;
}

export const checkDatabaseConnection = async (): Promise<DatabaseHealth> => {
  const startedAt = process.hrtime.bigint();
  await queryClient`SELECT 1`;
  const latencyMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;

  return {
    latencyMs: Math.round(latencyMs * 100) / 100,
  };
};

export const closeDatabaseConnection = async (): Promise<void> => {
  await queryClient.end({ timeout: 5 });
};
