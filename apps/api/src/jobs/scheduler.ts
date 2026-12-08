import { prisma } from '../lib/prisma.js';
import { logger } from '../lib/logger.js';
import { HOUR_MS, MINUTE_MS } from './time.js';
import { autoRejectStaleOrders, cleanup, expireRiderOffers, scanLowStock, weeklySettlements } from './tasks.js';

/**
 * In-process interval jobs.
 *
 * Several API instances may run behind a load balancer, so each run takes a PostgreSQL advisory lock and skips
 * when another instance holds it. Prisma uses a connection pool: a session-level pg_try_advisory_lock taken on one
 * pooled connection cannot reliably be released with pg_advisory_unlock from another, and would leak if a run
 * timed out. So the lock is pg_try_advisory_xact_lock taken inside one interactive transaction that pins a single
 * connection; PostgreSQL releases it when that transaction ends (success, error, timeout or process death).
 * The job body itself runs on other pool connections.
 *
 * Errors are logged and never crash the process. Nothing runs when NODE_ENV=test.
 */

export interface JobDef {
  name: string;
  /** Unique advisory lock key (keep stable; other services must not reuse 7311xx). */
  lockKey: number;
  everyMs: number;
  /** Delay before the first run after start-up. */
  firstRunMs: number;
  /** Upper bound for one run (also the transaction timeout). */
  timeoutMs: number;
  run: () => Promise<unknown>;
}

export const JOBS: JobDef[] = [
  { name: 'expire-rider-offers', lockKey: 731_101, everyMs: MINUTE_MS, firstRunMs: 15_000, timeoutMs: 50_000, run: () => expireRiderOffers() },
  { name: 'auto-reject-orders', lockKey: 731_102, everyMs: MINUTE_MS, firstRunMs: 20_000, timeoutMs: 50_000, run: () => autoRejectStaleOrders() },
  { name: 'low-stock-scan', lockKey: 731_103, everyMs: 30 * MINUTE_MS, firstRunMs: 60_000, timeoutMs: 5 * MINUTE_MS, run: () => scanLowStock() },
  { name: 'weekly-settlements', lockKey: 731_104, everyMs: HOUR_MS, firstRunMs: 90_000, timeoutMs: 10 * MINUTE_MS, run: () => weeklySettlements() },
  { name: 'cleanup', lockKey: 731_105, everyMs: 24 * HOUR_MS, firstRunMs: 2 * MINUTE_MS, timeoutMs: 10 * MINUTE_MS, run: () => cleanup() },
];

const timers: NodeJS.Timeout[] = [];
const running = new Set<string>();
let stopped = true;

/** Runs one job under its advisory lock. Returns false when another instance (or a previous run) holds it. */
export async function runExclusive(job: JobDef): Promise<boolean> {
  if (running.has(job.name)) return false;
  running.add(job.name);
  const started = Date.now();
  try {
    return await prisma.$transaction(
      async (tx) => {
        const [row] = await tx.$queryRaw<Array<{ locked: boolean }>>`SELECT pg_try_advisory_xact_lock(${job.lockKey}::bigint) AS locked`;
        if (!row?.locked) return false;
        const result = await job.run();
        logger.debug({ job: job.name, ms: Date.now() - started, result }, 'job finished');
        return true; // ending the transaction releases the lock
      },
      { maxWait: 10_000, timeout: job.timeoutMs },
    );
  } catch (err) {
    logger.error({ err, job: job.name }, 'job failed');
    return false;
  } finally {
    running.delete(job.name);
  }
}

export function startJobs() {
  if (process.env.NODE_ENV === 'test' || process.env.DISABLE_JOBS === 'true') return;
  if (!stopped) return;
  stopped = false;
  for (const job of JOBS) {
    const first = setTimeout(() => {
      if (stopped) return;
      void runExclusive(job);
      const every = setInterval(() => void runExclusive(job), job.everyMs);
      every.unref();
      timers.push(every);
    }, job.firstRunMs);
    first.unref();
    timers.push(first);
  }
  logger.info({ jobs: JOBS.map((j) => j.name) }, 'background jobs scheduled');
}

export function stopJobs() {
  stopped = true;
  while (timers.length) {
    const t = timers.pop()!;
    clearTimeout(t);
    clearInterval(t);
  }
}
