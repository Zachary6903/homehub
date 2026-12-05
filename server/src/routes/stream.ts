import type { FastifyInstance } from 'fastify';
import { requireLevel } from '../auth.js';
import { addClient } from '../lib/bus.js';

/** Server-Sent Events: tiny "changed" notifications so every screen stays in sync. */
export default async function streamRoutes(app: FastifyInstance) {
  app.get('/api/stream', async (req, reply) => {
    const a = requireLevel(req, 'view');
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no',
    });
    reply.raw.write(`retry: 3000\nevent: hello\ndata: ${JSON.stringify({ serverNow: Date.now() })}\n\n`);
    const remove = addClient(reply.raw, a.deviceId);
    req.raw.on('close', remove);
    reply.hijack();
  });
}
