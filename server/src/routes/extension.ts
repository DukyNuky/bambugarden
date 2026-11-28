import { createHash, randomBytes } from 'node:crypto';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { requireUser, type SessionUser } from '../lib/auth.js';
import { archiveProfile, archiveZip, isPrintableFile } from '../lib/library.js';
import { safeName } from '../lib/storage.js';

const digest = (token: string) => createHash('sha256').update(token).digest('hex');

async function authorize(request: FastifyRequest, reply: FastifyReply) {
  const auth = request.headers.authorization ?? '';
  const user = auth.startsWith('Bearer ') && db.prepare(
    'SELECT u.id, u.username, u.display_name, u.role FROM users u JOIN extension_keys k ON k.user_id=u.id WHERE k.digest=?',
  ).get(digest(auth.slice(7))) as SessionUser | undefined;
  if (!user) return reply.code(401).send({ error: 'Erweiterung in BambuGarden neu verbinden' });
  request.user = user;
}

function cleanSourceUrl(value: unknown): string {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  try {
    const url = new URL(raw);
    return ['https:', 'http:'].includes(url.protocol) ? url.href.slice(0, 500) : '';
  } catch {
    return '';
  }
}

export async function extensionRoutes(app: FastifyInstance) {
  app.post('/api/extension/key', { preHandler: requireUser }, async (request, reply) => {
    const key = randomBytes(32).toString('base64url');
    db.prepare('INSERT OR REPLACE INTO extension_keys(user_id,digest) VALUES (?,?)')
      .run(request.user!.id, digest(key));
    return reply.header('Cache-Control', 'no-store').send({ key });
  });
  app.delete('/api/extension/key', { preHandler: requireUser }, async (request) => {
    db.prepare('DELETE FROM extension_keys WHERE user_id=?').run(request.user!.id);
    return { ok: true };
  });
  app.get('/api/extension/account', { onRequest: authorize }, async (request) => ({
    username: request.user!.username, maxBytes: config.maxUploadMb * 1024 * 1024,
  }));

  const limit = config.maxUploadMb * 1024 * 1024;
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: limit },
    (_request, body, done) => done(null, body));
  app.post<{ Body: Buffer }>('/api/extension/archive', { onRequest: authorize, bodyLimit: limit },
    async (request, reply) => {
      let name = '';
      try { name = safeName(decodeURIComponent(String(request.headers['x-filename'] ?? ''))); }
      catch { return reply.code(400).send({ error: 'Ungültiger Dateiname' }); }
      if (!Buffer.isBuffer(request.body) || !request.body.length) {
        return reply.code(422).send({ error: 'Keine lesbare Datei empfangen' });
      }
      const sourceUrl = cleanSourceUrl(request.headers['x-source-url']);
      const rawSite = String(request.headers['x-source-site'] ?? '').trim().slice(0, 40);
      const tag = request.headers['x-makerworld'] === '1' ? 'MakerWorld' : rawSite;

      if (/\.zip$/i.test(name)) {
        try {
          return await archiveZip(request.body, name, { userId: request.user!.id, tag, sourceUrl });
        } catch (error) {
          return reply.code(422).send({ error: (error as Error).message });
        }
      }

      if (!isPrintableFile(name, request.body)) {
        return reply.code(422).send({ error: 'Keine lesbare STL-, 3MF- oder ZIP-Datei' });
      }
      return archiveProfile(request.body, name, '', '', request.user!.id, tag, sourceUrl);
    });
}
