import { defineConfig } from 'prisma/config';

// Prisma 7 no longer reads .env on its own. Node's built-in loader avoids a dotenv dependency;
// in production the env comes from the container, so a missing file is fine.
try {
  process.loadEnvFile('.env');
} catch {
  // no .env file — rely on the real environment
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // Migrations must run as the schema owner (bjj_owner), never as the RLS-restricted bjj_app the
  // API uses: bjj_app cannot create tables, and creating them as bjj_app would make it their
  // owner, which silently exempts it from RLS.
  datasource: { url: process.env['MIGRATION_DATABASE_URL'] ?? '' },
});
