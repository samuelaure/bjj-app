import { execFileSync } from 'node:child_process';
import pg from 'pg';

/**
 * Rebuilds the test database from the real migrations before the run, so the suite always tests
 * the schema production will get — including the hand-written RLS SQL — never a `db push`
 * approximation of it.
 */
export default async function setup(): Promise<void> {
  const ownerUrl = process.env['MIGRATION_DATABASE_URL'];
  if (!ownerUrl?.includes('test')) {
    throw new Error(`Refusing to reset a database whose URL does not mention "test": ${ownerUrl}`);
  }
  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  await client.query('DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;');
  await client.end();

  execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
    stdio: 'pipe',
    shell: process.platform === 'win32',
    env: process.env,
  });
}
