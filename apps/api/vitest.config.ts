import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

const TEST_DB = {
  app:
    process.env['TEST_DATABASE_URL'] ??
    'postgresql://bjj_app:dev_app_password@127.0.0.1:5442/bjj_test',
  owner:
    process.env['TEST_MIGRATION_DATABASE_URL'] ??
    'postgresql://bjj_owner:dev_owner_password@127.0.0.1:5442/bjj_test',
};

const TEST_ENV = {
  NODE_ENV: 'test',
  DATABASE_URL: TEST_DB.app,
  MIGRATION_DATABASE_URL: TEST_DB.owner,
  APP_ORIGIN: 'http://localhost:5173',
  COOKIE_SECURE: 'false',
};
// `test.env` reaches the test workers but not globalSetup, which runs in this process and needs
// the owner URL to rebuild the schema. Assigning here covers both; the same values, one source.
Object.assign(process.env, TEST_ENV);

export default defineConfig({
  // Vite's default transformer does not emit decorator metadata, which Nest's dependency
  // injection needs; SWC does.
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    globalSetup: ['test/global-setup.ts'],
    // One real database shared by all test files: run files one at a time, so one file's cleanup
    // cannot race another's assertions.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
    env: TEST_ENV,
  },
});
