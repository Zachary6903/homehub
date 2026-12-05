import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Repository root (this file lives in server/src or server/dist), so defaults don't depend on the working directory. */
const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const root = process.env.HOMEHUB_ROOT ?? path.join(appRoot, '.data');

function dir(envName: string, sub: string): string {
  const p = process.env[envName] ?? path.join(root, sub);
  fs.mkdirSync(p, { recursive: true });
  return p;
}

export const config = {
  port: Number(process.env.PORT ?? 3000),
  host: process.env.HOST ?? '0.0.0.0',
  env: process.env.NODE_ENV ?? 'development',
  version: process.env.HOMEHUB_VERSION ?? '1.0.0',
  dataDir: dir('HOMEHUB_DATA_DIR', 'data'),
  configDir: dir('HOMEHUB_CONFIG_DIR', 'config'),
  photosDir: dir('HOMEHUB_PHOTOS_DIR', 'photos'),
  backupsDir: dir('HOMEHUB_BACKUPS_DIR', 'backups'),
  logsDir: dir('HOMEHUB_LOGS_DIR', 'logs'),
  importsDir: dir('HOMEHUB_IMPORTS_DIR', 'imports'),
  /** Optional read-only external photo library (mounted by the operator). */
  libraryDir: process.env.HOMEHUB_LIBRARY_DIR ?? '',
  webDir: process.env.HOMEHUB_WEB_DIR ?? path.join(appRoot, 'web', 'dist'),
  /** Set to true only when served behind HTTPS (e.g. Tailscale Serve) so cookies get the Secure flag. */
  secureCookies: process.env.HOMEHUB_SECURE_COOKIES === 'true',
  trustProxy: process.env.HOMEHUB_TRUST_PROXY === 'true',
  tz: process.env.TZ ?? 'America/New_York',
};

export const isProd = config.env === 'production';
