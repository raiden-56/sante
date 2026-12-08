import { execSync } from 'node:child_process';

/**
 * Integration tests need a disposable PostgreSQL database in TEST_DATABASE_URL.
 * Migrations are applied once per run; test files truncate every table before each test.
 */
export default function setup() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    console.warn('\n[tests] TEST_DATABASE_URL is not set – integration tests will be skipped.\n');
    return;
  }
  if (!/test/i.test(url)) {
    throw new Error('TEST_DATABASE_URL must point to a database whose name contains "test" – it is wiped by the tests.');
  }
  // Apply the real migrations (including the hand-written CHECK constraints and append-only triggers).
  // Non-destructive: each test file empties the tables itself (helpers.resetDb).
  execSync('pnpm exec prisma migrate deploy', {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: url },
  });
}
