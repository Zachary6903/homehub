import dns from 'node:dns/promises';
import net from 'node:net';
import { HttpError } from '../auth.js';

function isPrivate(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split('.').map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
      || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const l = ip.toLowerCase();
  return l === '::1' || l === '::' || l.startsWith('fc') || l.startsWith('fd') || l.startsWith('fe80') || l.startsWith('::ffff:');
}

/**
 * Fetch a user-supplied public URL (recipe import). Blocks private/LAN addresses so the
 * feature cannot be used to probe the home network (SSRF).
 */
export async function fetchPublic(url: string, maxBytes = 3_000_000): Promise<string> {
  let u: URL;
  try { u = new URL(url); } catch { throw new HttpError(400, 'That does not look like a web address'); }
  if (!['http:', 'https:'].includes(u.protocol)) throw new HttpError(400, 'Only http and https links are supported');
  for (let hop = 0; hop < 4; hop++) {
    const addrs = await dns.lookup(u.hostname, { all: true }).catch(() => []);
    if (!addrs.length) throw new HttpError(400, 'Could not find that website');
    if (addrs.some((a) => isPrivate(a.address))) throw new HttpError(400, 'Local network addresses cannot be imported');
    const res = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'Mozilla/5.0 (HomeHub recipe import)', Accept: 'text/html' } });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) { u = new URL(res.headers.get('location')!, u); continue; }
    if (!res.ok) throw new HttpError(400, `The website responded with ${res.status}`);
    const reader = res.body!.getReader();
    const chunks: Uint8Array[] = []; let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > maxBytes) { reader.cancel(); break; }
      chunks.push(value);
    }
    return Buffer.concat(chunks).toString('utf8');
  }
  throw new HttpError(400, 'Too many redirects');
}
