import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { config } from '../config.js';
import { db, now, setSetting } from '../db.js';
import { createSession, HttpError } from '../auth.js';
import { hashPassword, randomDigits } from '../lib/crypto.js';
import { parse, color } from '../lib/validate.js';
import { seedDefaults } from '../seed.js';

const codeFile = path.join(config.configDir, 'setup-code.txt');

export function isSetUp(): boolean {
  return !!db().prepare("SELECT 1 FROM members WHERE role = 'admin' AND archived = 0").get();
}

/** A one-time code (printed in the container log) is required to claim a fresh install. */
export function ensureSetupCode(log: FastifyBaseLogger) {
  if (isSetUp()) {
    if (fs.existsSync(codeFile)) fs.rmSync(codeFile);
    return;
  }
  let code = fs.existsSync(codeFile) ? fs.readFileSync(codeFile, 'utf8').trim() : '';
  if (!code) {
    code = randomDigits(8);
    fs.writeFileSync(codeFile, code, { mode: 0o600 });
  }
  log.warn(`HomeHub is not set up yet. Open the web interface and use setup code: ${code}`);
}

function setupCode(): string {
  return fs.existsSync(codeFile) ? fs.readFileSync(codeFile, 'utf8').trim() : '';
}

const SetupBody = z.object({
  code: z.string().trim(),
  householdName: z.string().trim().min(1).max(80),
  adminName: z.string().trim().min(1).max(60),
  adminColor: color.optional(),
  password: z.string().min(8).max(200),
  timezone: z.string().min(1).max(80),
  units: z.enum(['imperial', 'metric']),
  location: z.object({ name: z.string().max(120), lat: z.number(), lon: z.number() }).nullable().optional(),
});

export default async function setupRoutes(app: FastifyInstance) {
  app.get('/api/setup/status', async () => ({ setUp: isSetUp() }));

  app.post('/api/setup', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    if (isSetUp()) throw new HttpError(409, 'HomeHub is already set up');
    const body = parse(SetupBody, req.body);
    const expected = setupCode();
    if (!expected || body.code !== expected) throw new HttpError(403, 'Setup code is incorrect. Find it in the HomeHub app log.');
    try { new Intl.DateTimeFormat('en-US', { timeZone: body.timezone }); } catch { throw new HttpError(400, 'Unknown time zone'); }

    const t = now();
    const memberId = db().transaction(() => {
      seedDefaults(body.householdName);
      setSetting('timezone', body.timezone);
      setSetting('units', body.units);
      if (body.location) setSetting('weather_location', body.location);
      const r = db().prepare(`INSERT INTO members (name, color, avatar, role, password_hash, sort, created_at)
        VALUES (?, ?, ?, 'admin', ?, 0, ?)`).run(body.adminName, body.adminColor ?? '#6366f1', body.adminName[0].toUpperCase(),
        hashPassword(body.password), t);
      return Number(r.lastInsertRowid);
    })();
    fs.rmSync(codeFile, { force: true });
    createSession(reply, req, { memberId });
    return { ok: true };
  });
}
