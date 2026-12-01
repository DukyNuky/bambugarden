import type { FastifyInstance } from 'fastify';
import { db } from '../db/index.js';
import { requireUser } from '../lib/auth.js';
import { loadChangelog, unseenReleases } from '../lib/changelog.js';
import { buildInfo } from '../version.js';

export async function changelogRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', requireUser);

  /**
   * Das ganze Changelog plus das, was dieser Benutzer seit seinem letzten
   * Besuch noch nicht gesehen hat. „Gesehen“ gilt pro Benutzer, nicht pro
   * Browser — wer am Handy schon gelesen hat, wird am PC nicht noch mal gefragt.
   */
  app.get('/api/changelog', async (request) => {
    const releases = loadChangelog();
    const row = db.prepare('SELECT changelog_seen FROM users WHERE id = ?').get(request.user!.id) as
      | { changelog_seen: string | null }
      | undefined;
    const seen = row?.changelog_seen ?? null;
    const unseen = seen === buildInfo.version ? [] : unseenReleases(releases, buildInfo.version, seen);
    return { current: buildInfo.version, seen, releases, unseen: unseen.map((release) => release.version) };
  });

  app.post('/api/changelog/seen', async (request) => {
    db.prepare('UPDATE users SET changelog_seen = ? WHERE id = ?').run(buildInfo.version, request.user!.id);
    return { ok: true, seen: buildInfo.version };
  });
}
