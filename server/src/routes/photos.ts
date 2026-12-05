import type { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { z } from 'zod';
import { config } from '../config.js';
import { db, getSetting, now } from '../db.js';
import { HttpError, requireLevel } from '../auth.js';
import { publish } from '../lib/bus.js';
import { parse, idParam } from '../lib/validate.js';

sharp.cache(false);
sharp.concurrency(1); // keep memory low on the NAS

const SIZES = { full: 1600, thumb: 360 } as const;
const fileFor = (name: string, size: keyof typeof SIZES) => path.join(config.photosDir, size, name);
for (const s of Object.keys(SIZES)) fs.mkdirSync(path.join(config.photosDir, s), { recursive: true });

export function photoUsageBytes(): number {
  return (db().prepare('SELECT COALESCE(SUM(bytes), 0) FROM photos').pluck().get() as number);
}

/**
 * Photos are resized on the server (EXIF rotation applied, metadata stripped) so the iPad only ever
 * downloads a ~300 KB JPEG. Originals are not kept, which keeps NAS usage small.
 */
async function ingest(buf: Buffer, albumId: number | null, source: 'upload' | 'library', sourcePath: string | null) {
  const img = sharp(buf, { failOn: 'error', limitInputPixels: 120_000_000 }).rotate();
  const meta = await img.metadata();
  if (!meta.width || !meta.height) throw new HttpError(400, 'Unsupported image');
  const name = `${crypto.randomUUID()}.jpg`;
  const full = await img.clone().resize(SIZES.full, SIZES.full, { fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 80, mozjpeg: true }).toBuffer({ resolveWithObject: true });
  const thumb = await img.clone().resize(SIZES.thumb, SIZES.thumb, { fit: 'cover' }).jpeg({ quality: 72 }).toBuffer();
  fs.writeFileSync(fileFor(name, 'full'), full.data);
  fs.writeFileSync(fileFor(name, 'thumb'), thumb);
  let taken: number | null = null;
  const exifDate = meta.exif ? meta.exif.toString('latin1').match(/(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/) : null;
  if (exifDate) taken = Date.UTC(+exifDate[1], +exifDate[2] - 1, +exifDate[3], +exifDate[4], +exifDate[5]);
  const r = db().prepare(`INSERT INTO photos (album_id, file, source, source_path, width, height, bytes, taken_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(albumId, name, source, sourcePath, full.info.width, full.info.height, full.data.length + thumb.length, taken, now());
  return Number(r.lastInsertRowid);
}

export default async function photoRoutes(app: FastifyInstance) {
  app.get('/api/photos', async (req) => {
    requireLevel(req, 'view');
    const q = parse(z.object({ album: z.coerce.number().int().optional(), favorites: z.coerce.boolean().optional() }), req.query);
    let where = '1=1'; const params: unknown[] = [];
    if (q.album) { where += ' AND album_id = ?'; params.push(q.album); }
    if (q.favorites) where += ' AND favorite = 1';
    return {
      photos: db().prepare(`SELECT id, album_id, width, height, favorite, caption, taken_at, created_at FROM photos WHERE ${where} ORDER BY COALESCE(taken_at, created_at) DESC LIMIT 2000`).all(...params),
      albums: db().prepare('SELECT a.*, (SELECT COUNT(*) FROM photos p WHERE p.album_id = a.id) AS count FROM albums a ORDER BY name').all(),
      usageBytes: photoUsageBytes(),
      limitBytes: getSetting('photo_storage_limit_mb', 2048) * 1024 * 1024,
      libraryAvailable: !!config.libraryDir && fs.existsSync(config.libraryDir),
    };
  });

  app.get('/api/photos/:id/:size', async (req, reply) => {
    requireLevel(req, 'view');
    const p = parse(z.object({ id: z.coerce.number().int(), size: z.enum(['full', 'thumb']) }), req.params);
    const row = db().prepare('SELECT file FROM photos WHERE id = ?').get(p.id) as { file: string } | undefined;
    if (!row) throw new HttpError(404, 'Photo not found');
    const f = fileFor(row.file, p.size);
    if (!fs.existsSync(f)) throw new HttpError(404, 'Photo file missing');
    reply.header('Cache-Control', 'private, max-age=604800, immutable');
    return reply.type('image/jpeg').send(fs.createReadStream(f));
  });

  app.post('/api/photos', async (req) => {
    requireLevel(req, 'household');
    const q = parse(z.object({ album: z.coerce.number().int().optional() }), req.query);
    const limit = getSetting('photo_storage_limit_mb', 2048) * 1024 * 1024;
    const ids: number[] = []; const errors: string[] = [];
    for await (const part of req.files()) {
      if (photoUsageBytes() > limit) { errors.push('Photo storage limit reached'); await part.toBuffer(); continue; }
      if (!/^image\/(jpeg|png|webp|gif|tiff|avif)$/.test(part.mimetype)) { errors.push(`${part.filename}: unsupported type`); await part.toBuffer(); continue; }
      try { ids.push(await ingest(await part.toBuffer(), q.album ?? null, 'upload', null)); } catch (e) { errors.push(`${part.filename}: ${(e as Error).message}`); }
    }
    publish('photos');
    return { ids, errors };
  });

  app.put('/api/photos/:id', async (req) => {
    requireLevel(req, 'household');
    const { id } = parse(idParam, req.params);
    const b = parse(z.object({ favorite: z.boolean().optional(), albumId: z.number().int().nullable().optional(), caption: z.string().max(200).nullable().optional() }), req.body);
    if (b.favorite !== undefined) db().prepare('UPDATE photos SET favorite = ? WHERE id = ?').run(b.favorite ? 1 : 0, id);
    if (b.albumId !== undefined) db().prepare('UPDATE photos SET album_id = ? WHERE id = ?').run(b.albumId, id);
    if (b.caption !== undefined) db().prepare('UPDATE photos SET caption = ? WHERE id = ?').run(b.caption, id);
    publish('photos');
    return { ok: true };
  });

  app.delete('/api/photos/:id', async (req) => {
    requireLevel(req, 'manage');
    const { id } = parse(idParam, req.params);
    const row = db().prepare('SELECT file FROM photos WHERE id = ?').get(id) as { file: string } | undefined;
    if (row) {
      for (const s of Object.keys(SIZES) as (keyof typeof SIZES)[]) fs.rmSync(fileFor(row.file, s), { force: true });
      db().prepare('DELETE FROM photos WHERE id = ?').run(id);
    }
    publish('photos');
    return { ok: true };
  });

  app.post('/api/albums', async (req) => {
    requireLevel(req, 'household');
    const b = parse(z.object({ name: z.string().trim().min(1).max(60) }), req.body);
    const r = db().prepare('INSERT INTO albums (name, created_at) VALUES (?, ?)').run(b.name, now());
    publish('photos');
    return { id: Number(r.lastInsertRowid) };
  });
  app.delete('/api/albums/:id', async (req) => {
    requireLevel(req, 'manage');
    const { id } = parse(idParam, req.params);
    db().prepare('DELETE FROM albums WHERE id = ?').run(id);
    publish('photos');
    return { ok: true };
  });

  /** Optional: import a sample of a read-only mounted photo library. Only resized copies are stored. */
  app.post('/api/photos/library-import', async (req) => {
    requireLevel(req, 'admin');
    const b = parse(z.object({ folder: z.string().max(500).default(''), max: z.number().int().min(1).max(500).default(100), albumId: z.number().int().nullable().optional() }), req.body);
    if (!config.libraryDir || !fs.existsSync(config.libraryDir)) throw new HttpError(400, 'No photo library is mounted (set HOMEHUB_LIBRARY_DIR)');
    const root = path.resolve(config.libraryDir);
    const start = path.resolve(root, b.folder);
    if (!start.startsWith(root)) throw new HttpError(400, 'Folder must be inside the library');
    const known = new Set(db().prepare("SELECT source_path FROM photos WHERE source = 'library'").pluck().all() as string[]);
    const found: string[] = [];
    const walk = (d: string, depth: number) => {
      if (depth > 6 || found.length >= b.max) return;
      for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
        if (found.length >= b.max) return;
        const p = path.join(d, ent.name);
        if (ent.isDirectory() && !ent.name.startsWith('.')) walk(p, depth + 1);
        else if (/\.(jpe?g|png|webp)$/i.test(ent.name) && !known.has(path.relative(root, p))) found.push(p);
      }
    };
    walk(start, 0);
    let n = 0;
    for (const f of found) {
      try { await ingest(fs.readFileSync(f), b.albumId ?? null, 'library', path.relative(root, f)); n++; } catch { /* skip unreadable */ }
    }
    publish('photos');
    return { imported: n };
  });
}
