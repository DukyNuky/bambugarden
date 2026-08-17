import type { FastifyInstance } from 'fastify';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { requireUser } from '../lib/auth.js';
import { createModel, ingest } from '../lib/library.js';
import { resolveLink, type LinkMeta } from '../lib/linkmeta.js';
import {
  fetchCover,
  fetchDesign,
  fetchDesignFiles,
  makerworldDesignId,
  type FetchedFile,
} from '../lib/makerworld.js';
import { storeThumbnail } from '../lib/storage.js';
import type { CloudRegion } from '../printer/cloud.js';

const STATUSES = new Set(['open', 'planned', 'printed', 'rejected']);

type WishRow = {
  id: number;
  url: string;
  title: string;
  image_url: string | null;
  designer: string | null;
  notes: string;
  model_id: number | null;
};

/**
 * Für den Download bei MakerWorld wird ein angemeldetes Bambu-Konto gebraucht.
 * Genommen wird das Token, das ohnehin an einem Drucker hängt — ein zweites
 * Login wäre dasselbe Konto.
 */
function cloudCredentials(): { token: string; region: CloudRegion } | null {
  const row = db
    .prepare(
      `SELECT cloud_token, cloud_region FROM printers
        WHERE cloud_token IS NOT NULL AND cloud_token != ''
        ORDER BY enabled DESC, id LIMIT 1`,
    )
    .get() as { cloud_token: string; cloud_region: string } | undefined;

  if (!row) return null;
  return { token: row.cloud_token, region: row.cloud_region === 'cn' ? 'cn' : 'eu' };
}

export async function wishlistRoutes(app: FastifyInstance): Promise<void> {
  app.addHook('preHandler', requireUser);

  app.get<{ Querystring: { status?: string } }>('/api/wishlist', async (request) => {
    const userId = request.user!.id;
    const status = request.query.status;

    const items = db
      .prepare(
        `SELECT w.*, u.display_name AS created_by_name,
                (SELECT COUNT(*) FROM wishlist_votes v WHERE v.wishlist_id = w.id) AS votes,
                (SELECT COUNT(*) FROM wishlist_votes v WHERE v.wishlist_id = w.id AND v.user_id = ?) AS voted,
                m.title AS model_title
           FROM wishlist w
           LEFT JOIN users u ON u.id = w.created_by
           LEFT JOIN models m ON m.id = w.model_id
          ${status && STATUSES.has(status) ? 'WHERE w.status = ?' : ''}
          ORDER BY votes DESC, w.created_at DESC`,
      )
      .all(...(status && STATUSES.has(status) ? [userId, status] : [userId]));

    return { items };
  });

  /** Vorschau, bevor der Eintrag gespeichert wird — der Dialog zeigt sie an. */
  app.get<{ Querystring: { url?: string } }>('/api/wishlist/preview', async (request, reply) => {
    const url = request.query.url?.trim() ?? '';
    if (!/^https?:\/\//i.test(url)) return reply.code(400).send({ error: 'Ungültiger Link' });

    const existing = db.prepare('SELECT id, title FROM wishlist WHERE url = ?').get(url) as
      | { id: number; title: string }
      | undefined;

    return { meta: await resolveLink(url), duplicate: existing ?? null };
  });

  app.post<{ Body: { url?: string; title?: string; notes?: string } }>(
    '/api/wishlist',
    async (request, reply) => {
      const url = request.body?.url?.trim() ?? '';
      if (!/^https?:\/\//i.test(url)) {
        return reply.code(400).send({ error: 'Bitte einen vollständigen http(s)-Link angeben' });
      }

      const duplicate = db.prepare('SELECT id FROM wishlist WHERE url = ?').get(url) as
        | { id: number }
        | undefined;
      if (duplicate) {
        return reply.code(409).send({ error: 'Dieser Link steht schon auf der Wunschliste', id: duplicate.id });
      }

      const meta: Partial<LinkMeta> = config.fetchWishlistMetadata ? await resolveLink(url) : {};
      const title = request.body?.title?.trim() || meta.title || url;

      const result = db
        .prepare(
          'INSERT INTO wishlist (url, title, image_url, designer, notes, created_by) VALUES (?, ?, ?, ?, ?, ?)',
        )
        .run(url, title.slice(0, 200), meta.image ?? null, meta.designer ?? null, request.body?.notes ?? '', request.user!.id);

      const id = Number(result.lastInsertRowid);
      // Wer etwas vorschlägt, stimmt implizit dafür.
      db.prepare('INSERT OR IGNORE INTO wishlist_votes (wishlist_id, user_id) VALUES (?, ?)').run(
        id,
        request.user!.id,
      );

      return { id, title, image_url: meta.image ?? null };
    },
  );

  app.patch<{ Params: { id: string }; Body: { status?: string; notes?: string; title?: string; modelId?: number | null } }>(
    '/api/wishlist/:id',
    async (request, reply) => {
      const id = Number(request.params.id);
      const item = db.prepare('SELECT created_by FROM wishlist WHERE id = ?').get(id) as
        | { created_by: number | null }
        | undefined;
      if (!item) return reply.code(404).send({ error: 'Eintrag nicht gefunden' });

      const isOwner = item.created_by === request.user!.id;
      const isAdmin = request.user!.role === 'admin';
      const { status, notes, title, modelId } = request.body ?? {};

      // Über den Status entscheidet, wer druckt — also nur Admins.
      if (status !== undefined) {
        if (!isAdmin) return reply.code(403).send({ error: 'Nur Admins ändern den Status' });
        if (!STATUSES.has(status)) return reply.code(400).send({ error: 'Unbekannter Status' });
        db.prepare('UPDATE wishlist SET status = ? WHERE id = ?').run(status, id);
      }

      if (notes !== undefined || title !== undefined) {
        if (!isOwner && !isAdmin) {
          return reply.code(403).send({ error: 'Nur der Ersteller oder ein Admin darf bearbeiten' });
        }
        if (notes !== undefined) db.prepare('UPDATE wishlist SET notes = ? WHERE id = ?').run(notes, id);
        if (title !== undefined && title.trim()) {
          db.prepare('UPDATE wishlist SET title = ? WHERE id = ?').run(title.trim().slice(0, 200), id);
        }
      }

      if (modelId !== undefined) {
        if (!isAdmin) return reply.code(403).send({ error: 'Nur Admins verknüpfen Models' });
        db.prepare('UPDATE wishlist SET model_id = ? WHERE id = ?').run(modelId ?? null, id);
      }

      db.prepare("UPDATE wishlist SET updated_at = datetime('now') WHERE id = ?").run(id);
      return { ok: true };
    },
  );

  /**
   * Einen Wunsch in die Bibliothek holen: Model anlegen, Titelbild als
   * Vorschau setzen und — bei MakerWorld und hinterlegtem Cloud-Konto — die
   * druckbaren Dateien gleich mit herunterladen. Ohne Dateien bleibt der
   * Eintrag als Steckbrief mit Quell-Link stehen; hochladen kann man dann
   * wie gewohnt von Hand.
   */
  app.post<{ Params: { id: string } }>('/api/wishlist/:id/import', async (request, reply) => {
    const id = Number(request.params.id);
    const wish = db.prepare('SELECT * FROM wishlist WHERE id = ?').get(id) as WishRow | undefined;
    if (!wish) return reply.code(404).send({ error: 'Eintrag nicht gefunden' });

    if (wish.model_id && db.prepare('SELECT 1 FROM models WHERE id = ?').get(wish.model_id)) {
      return reply.code(409).send({
        error: 'Dieser Wunsch liegt schon in der Bibliothek',
        modelId: wish.model_id,
      });
    }

    const userId = request.user!.id;
    const designId = makerworldDesignId(wish.url);
    const credentials = cloudCredentials();

    const design = designId
      ? await fetchDesign(designId, { token: credentials?.token, region: credentials?.region })
      : null;

    // Ohne MakerWorld-Steckbrief reicht, was am Wunsch hängt — angereichert
    // um das, was die Seite per OpenGraph hergibt.
    const fallback: Partial<LinkMeta> =
      !design && config.fetchWishlistMetadata ? await resolveLink(wish.url).catch(() => ({}) as LinkMeta) : {};

    const title = design?.title || wish.title || fallback.title || wish.url;
    const modelId = createModel(userId, title.slice(0, 200), {
      description: design?.description ?? '',
      sourceUrl: wish.url,
      designer: design?.designer || wish.designer || fallback.designer || '',
      license: design?.license || fallback.license || '',
      tags: (design?.tags ?? []).join(','),
    });

    let files: FetchedFile[] = [];
    let warning: string | undefined;

    if (design && credentials) {
      const result = await fetchDesignFiles(design, credentials.token, credentials.region);
      files = result.files;
      warning = result.warning;
    } else if (design) {
      warning =
        'Ohne hinterlegtes Bambu-Cloud-Konto gibt MakerWorld keine Dateien heraus — der Eintrag wurde ohne Dateien angelegt.';
    } else {
      warning = 'Von dieser Seite lassen sich keine Dateien holen — der Eintrag wurde ohne Dateien angelegt.';
    }

    for (const file of files) {
      try {
        await ingest(modelId, userId, file.buffer, file.name);
      } catch (error) {
        request.log.warn({ err: error, file: file.name }, 'Import-Datei konnte nicht eingelagert werden');
      }
    }

    // Das Titelbild der Quelle ist meist aussagekräftiger als die Plattenansicht
    // aus der 3MF — es gewinnt deshalb als Bild des Models.
    const coverUrl = design?.coverUrl ?? wish.image_url ?? fallback.image;
    if (coverUrl) {
      const cover = await fetchCover(coverUrl).catch(() => null);
      if (cover) {
        const name = await storeThumbnail(cover.buffer, cover.ext);
        db.prepare('UPDATE models SET thumb = ? WHERE id = ?').run(name, modelId);
      }
    }

    db.prepare("UPDATE wishlist SET model_id = ?, updated_at = datetime('now') WHERE id = ?").run(
      modelId,
      id,
    );

    const stored = db.prepare('SELECT COUNT(*) AS n FROM files WHERE model_id = ?').get(modelId) as {
      n: number;
    };
    return { modelId, title, files: stored.n, warning: stored.n > 0 ? undefined : warning };
  });

  app.post<{ Params: { id: string } }>('/api/wishlist/:id/vote', async (request) => {
    const id = Number(request.params.id);
    const userId = request.user!.id;
    const existing = db
      .prepare('SELECT 1 FROM wishlist_votes WHERE wishlist_id = ? AND user_id = ?')
      .get(id, userId);

    if (existing) {
      db.prepare('DELETE FROM wishlist_votes WHERE wishlist_id = ? AND user_id = ?').run(id, userId);
    } else {
      db.prepare('INSERT INTO wishlist_votes (wishlist_id, user_id) VALUES (?, ?)').run(id, userId);
    }

    const votes = db
      .prepare('SELECT COUNT(*) AS n FROM wishlist_votes WHERE wishlist_id = ?')
      .get(id) as { n: number };
    return { voted: !existing, votes: votes.n };
  });

  app.delete<{ Params: { id: string } }>('/api/wishlist/:id', async (request, reply) => {
    const id = Number(request.params.id);
    const item = db.prepare('SELECT created_by FROM wishlist WHERE id = ?').get(id) as
      | { created_by: number | null }
      | undefined;
    if (!item) return reply.code(404).send({ error: 'Eintrag nicht gefunden' });
    if (item.created_by !== request.user!.id && request.user!.role !== 'admin') {
      return reply.code(403).send({ error: 'Nur der Ersteller oder ein Admin darf löschen' });
    }

    db.prepare('DELETE FROM wishlist WHERE id = ?').run(id);
    return { ok: true };
  });
}
