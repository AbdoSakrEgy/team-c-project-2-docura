import { defineConfig } from 'drizzle-kit';

// drizzle-kit does not read env files on its own. `generate` works without
// DATABASE_URL; `migrate` and `studio` need it (same file as the app uses).
try {
  process.loadEnvFile('config/.env.dev');
} catch {
  // no env file: use the variables already in the environment
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/database/schema/index.ts',
  out: './drizzle',
  dbCredentials: { url: process.env.DATABASE_URL ?? '' },
  strict: true,
  verbose: true,
});
