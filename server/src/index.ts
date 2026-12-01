import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import { config } from './config.js';
import { db } from './db/index.js';
import { hashPassword } from './lib/auth.js';
import { tidyArchivedTitles } from './lib/library.js';
import { pruneMeshCache } from './lib/storage.js';
import { backfillGeometry, backfillMakerworld } from './lib/variants.js';
import { startPrintArchive, stopPrintArchive } from './printer/archive.js';
import { printerManager } from './printer/manager.js';
import { startTaskSync, stopTaskSync } from './printer/taskSync.js';
import { adminRoutes } from './routes/admin.js';
import { authRoutes } from './routes/auth.js';
import { changelogRoutes } from './routes/changelog.js';
import { collectionRoutes } from './routes/collections.js';
import { extensionRoutes } from './routes/extension.js';
import { helperRoutes } from './routes/helper.js';
import { modelRoutes } from './routes/models.js';
import { printerRoutes } from './routes/printers.js';
import { statsRoutes } from './routes/stats.js';
import { wishlistRoutes } from './routes/wishlist.js';
import { buildInfo } from './version.js';

const here = dirname(fileURLToPath(import.meta.url));

const app = Fastify({
  logger: { level: process.env.LOG_LEVEL ?? 'info' },
  bodyLimit: 2 * 1024 * 1024,
  trustProxy: true,
});

/**
 * Beim allerersten Start einen Admin anlegen. Ohne ADMIN_PASSWORD wird ein
 * Zufallspasswort erzeugt und einmalig ins Log geschrieben.
 */
async function seedAdmin(): Promise<void> {
  const count = db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number };
  if (count.n > 0) return;

  const password = config.adminPassword || Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  db.prepare(
    "INSERT INTO users (username, display_name, password_hash, role) VALUES (?, ?, ?, 'admin')",
  ).run(config.adminUser, config.adminUser, await hashPassword(password));

  if (config.adminPassword) {
    app.log.info(`Admin "${config.adminUser}" angelegt (Passwort aus ADMIN_PASSWORD).`);
  } else {
    app.log.warn(
      `Admin "${config.adminUser}" angelegt. Generiertes Passwort: ${password} — bitte sofort ändern.`,
    );
  }
}

/**
 * Fastify lehnt "Content-Type: application/json" mit leerem Body sonst mit 400
 * ab. Viele Endpunkte hier brauchen gar keinen Body (Löschen, Favorit, Vote),
 * und manche HTTP-Clients senden den Header trotzdem mit.
 */
function acceptEmptyJsonBody(): void {
  app.addContentTypeParser('application/json', { parseAs: 'string' }, (_request, body, done) => {
    const raw = typeof body === 'string' ? body.trim() : '';
    if (!raw) {
      done(null, {});
      return;
    }
    try {
      done(null, JSON.parse(raw));
    } catch (error) {
      (error as Error & { statusCode?: number }).statusCode = 400;
      done(error as Error, undefined);
    }
  });
}

async function main(): Promise<void> {
  await seedAdmin();

  acceptEmptyJsonBody();

  await app.register(cookie, { secret: config.sessionSecret });
  await app.register(multipart, {
    limits: {
      fileSize: config.maxUploadMb * 1024 * 1024,
      files: 30,
      fieldSize: 64 * 1024,
    },
  });

  await app.register(authRoutes);
  await app.register(adminRoutes);
  await app.register(modelRoutes);
  await app.register(wishlistRoutes);
  await app.register(printerRoutes);
  await app.register(statsRoutes);
  await app.register(helperRoutes);
  await app.register(extensionRoutes);
  await app.register(collectionRoutes);
  await app.register(changelogRoutes);

  // Bewusst ohne Anmeldung erreichbar: so lässt sich von außen (Portainer,
  // Uptime-Monitor, curl) prüfen, welcher Stand gerade läuft.
  const versionPayload = () => ({
    ...buildInfo,
    uptimeSeconds: Math.round(process.uptime()),
  });

  app.get('/api/health', async () => ({ ok: true, ...versionPayload() }));
  app.get('/api/version', async () => versionPayload());

  // Gebautes Frontend ausliefern; im Dev-Modus übernimmt das der Vite-Server.
  const webDir = process.env.WEB_DIR ?? findWebDir();
  if (webDir) {
    // Signierte Firefox-Erweiterung mit x-xpinstall ausliefern, damit Firefox
    // beim Klick direkt den Installationsdialog („Hinzufügen“) öffnet.
    app.get('/bambugarden-firefox.xpi', async (_request, reply) => {
      reply.type('application/x-xpinstall');
      return reply.sendFile('bambugarden-firefox.xpi');
    });

    await app.register(fastifyStatic, { root: webDir, index: ['index.html'] });

    // SPA-Fallback: alles, was keine API-Route ist, bekommt die index.html.
    app.setNotFoundHandler((request, reply) => {
      if (request.url.startsWith('/api/')) {
        return reply.code(404).send({ error: 'Unbekannter Endpunkt' });
      }
      return reply.sendFile('index.html');
    });
  } else {
    app.log.warn('Kein Frontend-Build gefunden — es wird nur die API bereitgestellt.');
  }

  printerManager.start(app.log);
  // Vorschaunetze einer älteren Extraktion verwerfen; sie werden neu berechnet.
  pruneMeshCache()
    .then((removed) => {
      if (removed > 0) app.log.info(`${removed} veraltete 3D-Vorschaunetze verworfen.`);
    })
    .catch((error: Error) => app.log.warn({ err: error }, 'Mesh-Cache konnte nicht aufgeräumt werden'));
  // Trägt Filamentgewichte aus der Bambu-Cloud nach (nur Cloud-Drucker).
  startTaskSync(app.log);
  // Sichert nach jedem Druck die Platte von der SD-Karte (wenn der Zugriff eingerichtet ist).
  startPrintArchive(app.log);

  await app.listen({ port: config.port, host: config.host });
  app.log.info(
    `BambuGarden ${buildInfo.version} (${buildInfo.commit}, gebaut ${buildInfo.buildTime}) ` +
      `läuft auf http://${config.host}:${config.port}`,
  );

  try {
    const tidied = tidyArchivedTitles();
    if (tidied > 0) app.log.info(`Titel aus Druckaufträgen geglättet: ${tidied}`);
  } catch (error) {
    app.log.warn({ err: error }, 'Titel konnten nicht geglättet werden');
  }

  // MakerWorld-Kennungen älterer 3MFs einmalig nachtragen — erst nach dem Start,
  // damit der Server derweil schon antwortet.
  backfillMakerworld()
    .then(({ checked, found }) => {
      if (checked > 0) app.log.info(`MakerWorld-Kennungen geprüft: ${checked} Dateien, ${found} mit Kennung.`);
    })
    .catch((error: Error) => app.log.warn({ err: error }, 'MakerWorld-Kennungen konnten nicht nachgetragen werden'))
    // Danach die Geometrie-Fingerabdrücke — beides liest die Dateien, also nacheinander.
    .then(() => backfillGeometry())
    .then((result) => {
      if (result && result.checked > 0) {
        app.log.info(`Geometrie geprüft: ${result.checked} Dateien, ${result.found} mit Fingerabdruck.`);
      }
    })
    .catch((error: Error) => app.log.warn({ err: error }, 'Geometrie konnte nicht nachgetragen werden'));
}

function findWebDir(): string | null {
  const candidates = [
    resolve(here, '../public'), // Container: /app/dist/index.js -> /app/public
    resolve(here, '../../public'),
    resolve(here, '../../web/dist'), // Monorepo-Build ohne Container
    join(process.cwd(), 'public'),
  ];
  return candidates.find((dir) => existsSync(join(dir, 'index.html'))) ?? null;
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    app.log.info('Herunterfahren …');
    stopTaskSync();
    stopPrintArchive();
    printerManager.stop();
    app.close().then(() => process.exit(0));
  });
}

main().catch((error) => {
  app.log.error(error);
  process.exit(1);
});
