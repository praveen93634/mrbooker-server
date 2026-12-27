import 'dotenv/config';
import { defineConfig } from 'drizzle-kit';

const connectionUrl = process.env.DIRECT_URL || process.env.DATABASE_URL;

if (!connectionUrl) {
  throw new Error('DIRECT_URL or DATABASE_URL must be set to run Drizzle Kit commands.');
}

export default defineConfig({
  schema: './src/db/schema/index.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    url: connectionUrl,
  },
  strict: true,
  verbose: true,
});
