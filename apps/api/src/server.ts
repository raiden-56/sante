import http from 'node:http';
import { env } from './config/env.js';
import { createApp } from './app.js';
import { initSocket } from './realtime/socket.js';
import { logger } from './lib/logger.js';
import { prisma } from './lib/prisma.js';
import { startJobs, stopJobs } from './jobs/scheduler.js';

const app = createApp();
const server = http.createServer(app);
initSocket(server);

server.listen(env.PORT, () => {
  logger.info(`SANTHE API listening on http://localhost:${env.PORT}`);
  startJobs();
});

async function shutdown(signal: string) {
  logger.info(`${signal} received, shutting down`);
  stopJobs();
  server.close();
  await prisma.$disconnect();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
