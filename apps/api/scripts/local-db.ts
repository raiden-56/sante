/**
 * Zero-install PostgreSQL for local development and demos.
 *
 *   pnpm db:local      (from the repo root)
 *
 * Starts a real PostgreSQL 18 server from the `embedded-postgres` package – no system install,
 * no admin rights. Data lives in apps/api/.local-db (git-ignored) and survives restarts.
 * It creates the `santhe` and `santhe_test` databases on first run and keeps running until Ctrl+C.
 *
 * This is ONLY for development. To use your own PostgreSQL later, change DATABASE_URL and
 * TEST_DATABASE_URL in apps/api/.env and stop using this script.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';

export const LOCAL_DB = {
  port: Number(process.env.LOCAL_DB_PORT ?? 54329),
  user: 'postgres',
  // Local-only credential for a server bound to this machine; never use it for a real database.
  password: 'santhe-local',
  dir: path.resolve(process.cwd(), '.local-db'),
  databases: ['santhe', 'santhe_test'],
};

async function main() {
  const pg = new EmbeddedPostgres({
    databaseDir: LOCAL_DB.dir,
    user: LOCAL_DB.user,
    password: LOCAL_DB.password,
    port: LOCAL_DB.port,
    persistent: true,
    // UTF-8 is required for Kannada text; Windows would otherwise default to WIN1252.
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    // Listen on localhost only.
    postgresFlags: ['-c', 'listen_addresses=localhost'],
    onLog: () => undefined,
    onError: (e) => console.error('[local-db]', e),
  });

  if (!existsSync(path.join(LOCAL_DB.dir, 'PG_VERSION'))) {
    console.log('[local-db] First run: creating the database cluster…');
    await pg.initialise();
  }
  await pg.start();

  const client = pg.getPgClient();
  await client.connect();
  for (const name of LOCAL_DB.databases) {
    const exists = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (exists.rowCount === 0) {
      await client.query(`CREATE DATABASE "${name}"`);
      console.log(`[local-db] Created database ${name}`);
    }
  }
  await client.end();

  console.log(`[local-db] PostgreSQL ready on localhost:${LOCAL_DB.port} (data: ${LOCAL_DB.dir})`);
  console.log(`[local-db] DATABASE_URL=postgresql://${LOCAL_DB.user}:${LOCAL_DB.password}@localhost:${LOCAL_DB.port}/santhe?schema=public`);
  console.log('[local-db] Press Ctrl+C to stop.');

  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    console.log('\n[local-db] Stopping…');
    await pg.stop().catch(() => undefined);
    process.exit(0);
  };
  process.on('SIGINT', () => void stop());
  process.on('SIGTERM', () => void stop());
  // Keep the process alive.
  setInterval(() => undefined, 1 << 30);
}

main().catch((err) => {
  console.error('[local-db] Failed to start:', err);
  process.exit(1);
});
