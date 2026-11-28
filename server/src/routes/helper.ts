/**
 * Auslieferung des Bambu-Studio-Helfers.
 *
 * Der Helfer läuft auf dem Rechner mit Bambu Studio und öffnet Druckfiles
 * direkt — den Umweg über den Download-Ordner spart man sich damit. Hier
 * liegen nur die Endpunkte, über die er auf den Desktop kommt:
 *
 *   GET  /api/helper/info       Version, die diese Instanz ausliefert
 *   GET  /api/helper/token      gemeinsames Geheimnis (nur angemeldet)
 *   GET  /api/helper/install.sh fertig ausgefülltes Installationsskript
 *   GET  /api/helper/helper.py  der Helfer selbst
 */

import { existsSync, readFileSync } from 'node:fs';
import { timingSafeEqual } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { config } from '../config.js';
import { archiveProfile } from '../lib/library.js';
import { safeName } from '../lib/storage.js';
import { currentUser, requireUser } from '../lib/auth.js';

const here = dirname(fileURLToPath(import.meta.url));

/** Im Container liegt der Helfer unter /app/helper, im Repo unter ./helper. */
function helperDir(): string | null {
  const candidates = [
    resolve(here, '../helper'),
    resolve(here, '../../helper'),
    resolve(here, '../../../helper'),
    join(process.cwd(), 'helper'),
  ];
  return candidates.find((dir) => existsSync(join(dir, 'bambugarden-helper.py'))) ?? null;
}

function read(name: string): string | null {
  const dir = helperDir();
  if (!dir) return null;
  try {
    return readFileSync(join(dir, name), 'utf8');
  } catch {
    return null;
  }
}

/** Version aus dem Helfer-Quelltext lesen, damit sie nur an einer Stelle steht. */
function helperVersion(): string {
  const source = read('bambugarden-helper.py') ?? '';
  return /^VERSION = "([^"]+)"/m.exec(source)?.[1] ?? '0';
}

function originOf(request: FastifyRequest): string {
  const proto = (request.headers['x-forwarded-proto'] as string)?.split(',')[0] ?? request.protocol;
  const host = (request.headers['x-forwarded-host'] as string)?.split(',')[0] ?? request.headers.host;
  return `${proto}://${host}`;
}

function tokenMatches(given: string | undefined): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(config.helperToken);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function helperRoutes(app: FastifyInstance): Promise<void> {
  /**
   * Skript und Quelltext müssen auch ohne Session erreichbar sein: `curl` in
   * der Kommandozeile hat kein Cookie. Statt Anmeldung schützt das Token —
   * die Weboberfläche hängt es an den Link, den sie zum Kopieren anbietet.
   */
  app.get<{ Querystring: { t?: string } }>('/api/helper/install.sh', async (request, reply) => {
    if (!tokenMatches(request.query.t) && !currentUser(request)) {
      reply.header('Cache-Control', 'no-store').header('Vary', 'Accept');
      if (request.headers.accept?.includes('text/html')) {
        return reply.header('Referrer-Policy', 'no-referrer').redirect('/einstellungen/helfer');
      }
      return reply.code(403).send({ error: 'Installationslink ungültig — in BambuGarden neu holen' });
    }

    const script = read('install.sh');
    if (!script) return reply.code(404).send({ error: 'Helfer liegt diesem Build nicht bei' });

    const origin = config.publicUrl || originOf(request);
    const filled = script
      .replaceAll('__ORIGIN__', origin)
      .replaceAll('__TOKEN__', config.helperToken)
      .replaceAll('__VERSION__', helperVersion());

    return reply
      .header('Content-Type', 'text/x-shellscript; charset=utf-8')
      .header('Content-Disposition', 'attachment; filename="bambugarden-helfer-installieren.sh"')
      .header('Cache-Control', 'no-store')
      .send(filled);
  });

  // Der Quelltext enthält keine Geheimnisse — das Skript holt ihn ohne Token.
  app.get('/api/helper/helper.py', async (_request, reply) => {
    const source = read('bambugarden-helper.py');
    if (!source) return reply.code(404).send({ error: 'Helfer liegt diesem Build nicht bei' });

    return reply
      .header('Content-Type', 'text/x-python; charset=utf-8')
      .header('Cache-Control', 'no-store')
      .send(source);
  });

  app.register(async (archive) => {
    const limit = config.maxUploadMb * 1024 * 1024;
    archive.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: limit },
      (_request, body, done) => done(null, body));
    archive.post<{ Body: Buffer }>('/api/helper/archive', {
      bodyLimit: limit,
      onRequest: async (request, reply) => {
        const auth = request.headers.authorization;
        if (!auth?.startsWith('Bearer ') || !tokenMatches(auth.slice(7))) {
          return reply.code(403).send({ error: 'Helfer-Token ungültig' });
        }
      },
    }, async (request, reply) => {
      const field = (key: string) => {
        try {
          return decodeURIComponent(String(request.headers[key] ?? '')).trim();
        } catch {
          return '';
        }
      };
      const name = safeName(field('x-filename'));
      if (!name.toLowerCase().endsWith('.3mf') || !Buffer.isBuffer(request.body)
          || request.body.length < 4 || request.body.readUInt32LE(0) !== 0x04034b50) {
        return reply.code(400).send({ error: '3MF-Datei erwartet' });
      }
      return archiveProfile(request.body, name, field('x-title').slice(0, 250), field('x-designer').slice(0, 200));
    });
  });

  app.register(async (secured) => {
    secured.addHook('preHandler', requireUser);

    secured.get('/api/helper/info', async (request) => ({
      version: helperVersion(),
      available: helperDir() !== null,
      // Die Adresse, die der Helfer eingetragen bekommt. Zeigt sie ins Leere,
      // kommt der Helfer nicht an die Dateien — deshalb sichtbar machen.
      origin: config.publicUrl || originOf(request),
      publicUrlSet: Boolean(config.publicUrl),
      installUrl: `/api/helper/install.sh?t=${encodeURIComponent(config.helperToken)}`,
    }));

    secured.get('/api/helper/token', async () => ({ token: config.helperToken }));
  });
}
