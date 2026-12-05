import { buildApp } from './app.js';
import { config } from './config.js';
import { db } from './db.js';
import { startScheduler, stopScheduler } from './scheduler.js';
import { ensureSetupCode } from './routes/setup.js';

async function main() {
  db(); // open + migrate
  const app = await buildApp();
  ensureSetupCode(app.log);
  await app.listen({ port: config.port, host: config.host });
  startScheduler(app.log);

  const shutdown = async (sig: string) => {
    app.log.info(`${sig} received, shutting down`);
    stopScheduler();
    try { await app.close(); } catch { /* ignore */ }
    try { db().close(); } catch { /* ignore */ }
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
