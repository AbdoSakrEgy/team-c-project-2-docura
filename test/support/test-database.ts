import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { join } from 'node:path';
import { Client } from 'pg';
import {
  adminDatabaseUrl,
  TEST_DATABASE_NAME,
  testDatabaseUrl,
} from './test-env';

async function withAdmin(run: (admin: Client) => Promise<void>): Promise<void> {
  const admin = new Client({ connectionString: adminDatabaseUrl });
  await admin.connect();
  try {
    await run(admin);
  } finally {
    await admin.end();
  }
}

/** Drops and recreates docura_test, then applies every migration in drizzle/. */
export async function resetTestDatabase(): Promise<void> {
  await withAdmin(async (admin) => {
    await admin.query(
      `DROP DATABASE IF EXISTS "${TEST_DATABASE_NAME}" WITH (FORCE)`,
    );
    await admin.query(`CREATE DATABASE "${TEST_DATABASE_NAME}"`);
  });
  const client = new Client({ connectionString: testDatabaseUrl });
  await client.connect();
  try {
    await migrate(drizzle(client), {
      migrationsFolder: join(__dirname, '..', '..', 'drizzle'),
    });
  } finally {
    await client.end();
  }
}

export async function dropTestDatabase(): Promise<void> {
  await withAdmin(async (admin) => {
    await admin.query(
      `DROP DATABASE IF EXISTS "${TEST_DATABASE_NAME}" WITH (FORCE)`,
    );
  });
}
