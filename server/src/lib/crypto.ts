import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';

/**
 * Encryption key for integration secrets (OAuth tokens, CalDAV passwords, Home Assistant token).
 * Stored in the config dir, separately from the database, so a database backup alone never
 * exposes credentials. Can also be supplied via HOMEHUB_SECRET_KEY (64 hex chars).
 */
const keyFile = path.join(config.configDir, 'secret.key');
let key: Buffer | null = null;

export function secretKey(): Buffer {
  if (key) return key;
  if (process.env.HOMEHUB_SECRET_KEY) {
    key = Buffer.from(process.env.HOMEHUB_SECRET_KEY, 'hex');
    if (key.length !== 32) throw new Error('HOMEHUB_SECRET_KEY must be 64 hex characters');
    return key;
  }
  if (fs.existsSync(keyFile)) {
    key = Buffer.from(fs.readFileSync(keyFile, 'utf8').trim(), 'hex');
  } else {
    key = crypto.randomBytes(32);
    fs.writeFileSync(keyFile, key.toString('hex'), { mode: 0o600 });
  }
  return key;
}

export function encrypt(value: unknown): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', secretKey(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString('base64')}.${tag.toString('base64')}.${data.toString('base64')}`;
}

export function decrypt<T>(blob: string | null | undefined): T | null {
  if (!blob) return null;
  const [v, iv, tag, data] = blob.split('.');
  if (v !== 'v1') throw new Error('Unknown secret format');
  const decipher = crypto.createDecipheriv('aes-256-gcm', secretKey(), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  const out = Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]);
  return JSON.parse(out.toString('utf8')) as T;
}

/** scrypt password hashing (N=2^15). Format: scrypt$N$r$p$salt$hash */
export function hashPassword(pw: string): string {
  const salt = crypto.randomBytes(16);
  const N = 32768, r = 8, p = 1;
  const hash = crypto.scryptSync(pw, salt, 64, { N, r, p, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${N}$${r}$${p}$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function verifyPassword(pw: string, stored: string | null | undefined): boolean {
  if (!stored) return false;
  const [alg, N, r, p, salt, hash] = stored.split('$');
  if (alg !== 'scrypt') return false;
  const expected = Buffer.from(hash, 'base64');
  const actual = crypto.scryptSync(pw, Buffer.from(salt, 'base64'), expected.length, {
    N: Number(N), r: Number(r), p: Number(p), maxmem: 64 * 1024 * 1024,
  });
  return crypto.timingSafeEqual(expected, actual);
}

export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');
export const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
export function randomDigits(n: number): string {
  let s = '';
  for (let i = 0; i < n; i++) s += crypto.randomInt(0, 10).toString();
  return s;
}
