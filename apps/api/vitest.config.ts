import { existsSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// Make TEST_DATABASE_URL from apps/api/.env visible to the global setup and test workers.
if (existsSync('.env')) process.loadEnvFile('.env');

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    setupFiles: ['test/setup.ts'],
    globalSetup: ['test/globalSetup.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
