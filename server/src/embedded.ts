/**
 * Start HomeHub inside another program (the Windows desktop app) instead of as a stand-alone server.
 * Set HOMEHUB_ROOT (and any other HOMEHUB_* variables) BEFORE importing this module: config is read on import.
 *
 * The database and scheduler are started once; the HTTP server can be stopped and started again, for example to
 * switch between "this computer only" (127.0.0.1) and "devices on my network" (0.0.0.0).
 */
import fs from 'node:fs';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.js';
import { config } from './config.js';
import { db } from './db.js';
import { startScheduler, stopScheduler } from './scheduler.js';
import { ensureSetupCode, isSetUp } from './routes/setup.js';

export interface RunningServer { host: string; port: number; url: string; close(): Promise<void> }

let schedulerStarted = false;
let current: FastifyInstance | null = null;

export async function startServer(opts: { host: string; port: number }): Promise<RunningServer> {
  db(); // open + migrate
  const app = await buildApp();
  ensureSetupCode(app.log);
  try {
    await app.listen({ host: opts.host, port: opts.port });
  } catch (e) {
    await app.close().catch(() => undefined);
    throw e;
  }
  current = app;
  if (!schedulerStarted) { startScheduler(app.log); schedulerStarted = true; }
  const addr = app.server.address();
  const port = typeof addr === 'object' && addr ? addr.port : opts.port;
  return {
    host: opts.host, port, url: `http://127.0.0.1:${port}`,
    close: async () => { if (current === app) current = null; await app.close(); },
  };
}

/** The one-time setup code, until the household has been set up. */
export function pendingSetupCode(): string | null {
  if (isSetUp()) return null;
  try { return fs.readFileSync(path.join(config.configDir, 'setup-code.txt'), 'utf8').trim() || null; } catch { return null; }
}

export const dataPaths = { root: path.dirname(config.dataDir), backups: config.backupsDir, logs: config.logsDir };

/** Stop everything before the program exits. */
export async function stopAll(): Promise<void> {
  stopScheduler();
  schedulerStarted = false;
  if (current) await current.close().catch(() => undefined);
  current = null;
  try { db().close(); } catch { /* already closed */ }
}
