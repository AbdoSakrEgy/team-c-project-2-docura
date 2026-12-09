/**
 * Settings for end-to-end tests. Import this BEFORE AppModule so the app reads these
 * values instead of the real ones in config/.env.dev.
 *
 * - The database is a separate one, `docura_test`, on the same server as DATABASE_URL in
 *   config/.env.dev, so tests never touch your `docura` data.
 * - Secrets are throwaway test values; SMTP points nowhere (tests replace the mailer).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

export const TEST_DATABASE_NAME = 'docura_test';

const ENV_FILE = join(__dirname, '..', '..', 'config', '.env.dev');

// Jest gives each test file its own process.env, so read the file directly.
const devUrl = parseEnv(readFileSync(ENV_FILE, 'utf8')).DATABASE_URL;
if (!devUrl) throw new Error(`DATABASE_URL is missing from ${ENV_FILE}`);

const withDatabase = (name: string): string => {
  const url = new URL(devUrl);
  url.pathname = `/${name}`;
  return url.toString();
};

export const testDatabaseUrl = withDatabase(TEST_DATABASE_NAME);
/** The built-in `postgres` database, used only to create and drop docura_test. */
export const adminDatabaseUrl = withDatabase('postgres');

Object.assign(process.env, {
  DATABASE_URL: testDatabaseUrl,
  REDIS_URL: 'redis://localhost:6379', // tests replace the Redis client with FakeRedis
  JWT_ACCESS_SECRET: 'test-only-access-secret-0123456789-abcdefghij',
  JWT_ACCESS_TTL_SECONDS: '900',
  JWT_REFRESH_TTL_DAYS: '30',
  CODE_HASH_SECRET: 'test-only-code-secret-0123456789-abcdefghijkl',
  SMTP_HOST: 'localhost',
  SMTP_PORT: '1025',
  SMTP_SECURE: 'false',
  SMTP_USER: '',
  SMTP_PASS: '',
  MAIL_FROM: 'DOCURA <no-reply@docura.local>',
});
