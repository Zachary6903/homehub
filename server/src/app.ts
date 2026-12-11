import Fastify, { type FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import { HttpError, loadAuth } from './auth.js';
import { logStream } from './lib/logbuffer.js';
import { registerRoutes } from './routes/index.js';

export async function buildApp(opts: { logger?: boolean } = {}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: opts.logger === false ? false : { level: process.env.LOG_LEVEL ?? 'info', stream: logStream },
    trustProxy: config.trustProxy,
    bodyLimit: 2 * 1024 * 1024,
    // Live-update streams never finish on their own; close them so shutdown and restarts don't hang.
    forceCloseConnections: true,
  });

  await app.register(cookie);
  await app.register(multipart, { limits: { fileSize: 40 * 1024 * 1024, files: 50 } });
  await app.register(rateLimit, { max: 900, timeWindow: '1 minute', allowList: ['127.0.0.1'] });

  // Security headers for every response.
  app.addHook('onSend', async (req, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Referrer-Policy', 'same-origin');
    reply.header('Permissions-Policy', 'camera=(), geolocation=(), microphone=(), payment=(), usb=()');
    reply.header('Content-Security-Policy',
      "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; " +
      "connect-src 'self'; media-src 'self' data:; font-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
    if (req.url.startsWith('/api/')) reply.header('Cache-Control', 'no-store');
    return payload;
  });

  app.addHook('onRequest', async (req) => {
    if (!req.url.startsWith('/api/')) return;
    req.auth = loadAuth(req);
    // CSRF: state-changing API calls must carry a custom header (cannot be sent cross-site without CORS,
    // which HomeHub never enables) and, when present, a same-origin Origin header.
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && !req.url.startsWith('/api/oauth/')) {
      if (req.headers['x-homehub'] !== '1') throw new HttpError(403, 'Missing request header', 'csrf');
      const origin = req.headers.origin;
      if (origin) {
        const host = req.headers['x-forwarded-host'] ?? req.headers.host;
        try {
          if (new URL(origin).host !== host) throw new Error();
        } catch { throw new HttpError(403, 'Cross-origin request rejected', 'csrf'); }
      }
    }
  });

  app.setErrorHandler((err: Error & { statusCode?: number; code?: string; status?: number }, req, reply) => {
    if (err instanceof HttpError) {
      return reply.status(err.status).send({ error: err.message, code: err.code });
    }
    const status = err.statusCode ?? 500;
    if (status >= 500) req.log.error({ err }, 'request failed');
    return reply.status(status).send({ error: status >= 500 ? 'Something went wrong on the server' : err.message, code: err.code });
  });

  await registerRoutes(app);

  // Serve the built web app with SPA fallback.
  if (fs.existsSync(config.webDir)) {
    await app.register(fastifyStatic, {
      root: config.webDir,
      wildcard: false,
      setHeaders(res, filePath) {
        if (filePath.includes(`${path.sep}assets${path.sep}`)) res.header('Cache-Control', 'public, max-age=31536000, immutable');
        else res.header('Cache-Control', 'no-cache');
      },
    });
    app.setNotFoundHandler((req, reply) => {
      // Missing files (e.g. an old /assets/*.js after an upgrade) must 404 rather than receive the HTML page.
      if (req.url.startsWith('/api/') || req.method !== 'GET' || /\.[a-z0-9]{1,8}(\?|$)/i.test(req.url)) return reply.status(404).send({ error: 'Not found' });
      return reply.type('text/html').header('Cache-Control', 'no-cache').sendFile('index.html');
    });
  }
  return app;
}
