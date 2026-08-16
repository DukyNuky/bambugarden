import { createReadStream, existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { currentUser, requireUser } from '../lib/auth.js';
import { extractMesh } from '../lib/mesh.js';
import { detectKind, parseStl, parseThreeMf } from '../lib/parse.js';
import { absoluteUrl, bambuStudioUrl, createDownloadToken, verifyDownloadToken } from '../lib/share.js';
import {
  deleteFile,
  deleteMesh,
  deleteThumbnail,
  safeName,
  storeBuffer,
  storeThumbnail,
} from '../lib/storage.js';

type FileRow = {
  id: number;
  model_id: number;
  filename: string;
  orig_name: string;
  kind: string;
  size: number;
  thumb: string | null;
  meta: string;
};

function originOf(request: FastifyRequest): string {
  const proto = (request.headers['x-forwarded-proto'] as string)?.split(',')[0] ?? request.protocol;
  const host = (request.headers['x-forwarded-host'] as string)?.split(',')[0] ?? request.headers.host;
  return `${proto}://${host}`;
}

function setTags(modelId: number, tags: string[]): void {
  db.prepare('DELETE FROM model_tags WHERE model_id = ?').run(modelId);
  const insertTag = db.prepare('INSERT OR IGNORE INTO tags (name) VALUES (?)');
  const findTag = db.prepare('SELECT id FROM tags WHERE name = ?');
  const link = db.prepare('INSERT OR IGNORE INTO model_tags (model_id, tag_id) VALUES (?, ?)');

  for (const raw of tags) {
    const name = raw.trim().slice(0, 40);
    if (!name) continue;
    insertTag.run(name);
    const tag = findTag.get(name) as { id: number } | undefined;
    if (tag) link.run(modelId, tag.id);
  }
}

function tagsOf(modelId: number): string[] {
  return (
    db
      .prepare(
        'SELECT t.name FROM tags t JOIN model_tags mt ON mt.tag_id = t.id WHERE mt.model_id = ? ORDER BY t.name',
      )
      .all(modelId) as { name: string }[]
  ).map((r) => r.name);
}

/**
 * Speichert einen Upload, extrahiert Metadaten und legt ggf. ein Vorschaubild an.
 * `clientThumb` ist das im Browser gerenderte STL-Vorschaubild — 3MFs bringen
 * ihr eigenes mit.
 */
async function ingest(
  modelId: number,
  userId: number,
  buffer: Buffer,
  originalName: string,
  clientThumb?: Buffer,
): Promise<FileRow> {
  const kind = detectKind(originalName);
  const stored = await storeBuffer(buffer, originalName);

  let meta: unknown = {};
  let thumb: string | null = null;

  if (kind === 'stl') {
    meta = parseStl(buffer);
    if (clientThumb?.length) thumb = await storeThumbnail(clientThumb);
  } else if (kind === '3mf') {
    const parsed = parseThreeMf(buffer);
    meta = parsed.meta;
    if (parsed.thumbnail?.length) thumb = await storeThumbnail(parsed.thumbnail);
    else if (clientThumb?.length) thumb = await storeThumbnail(clientThumb);
  }

  const result = db
    .prepare(
      `INSERT INTO files (model_id, filename, orig_name, kind, size, sha256, thumb, meta, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      modelId,
      stored.filename,
      safeName(originalName),
      kind,
      stored.size,
      stored.sha256,
      thumb,
      JSON.stringify(meta),
      userId,
    );

  // Das erste gefundene Vorschaubild wird auch das Bild des Models.
  if (thumb) {
    db.prepare("UPDATE models SET thumb = ? WHERE id = ? AND (thumb IS NULL OR thumb = '')").run(
      thumb,
      modelId,
    );
  }
  db.prepare("UPDATE models SET updated_at = datetime('now') WHERE id = ?").run(modelId);

  return db.prepare('SELECT * FROM files WHERE id = ?').get(Number(result.lastInsertRowid)) as FileRow;
}

function createModel(
  userId: number,
  title: string,
  fields: Record<string, string> = {},
): number {
  const result = db
    .prepare(
      'INSERT INTO models (title, description, source_url, designer, license, created_by) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .run(
      title,
      fields.description ?? '',
      fields.sourceUrl || null,
      fields.designer || null,
      fields.license || null,
      userId,
    );

  const modelId = Number(result.lastInsertRowid);
  if (fields.tags) setTags(modelId, fields.tags.split(',').filter(Boolean));
  return modelId;
}

function titleFromFilename(name: string): string {
  return (
    name
      .replace(/\.gcode\.3mf$/i, '')
      .replace(/\.[^.]+$/, '')
      .replace(/[_]+/g, ' ')
      .trim() || name
  );
}

export async function modelRoutes(app: FastifyInstance): Promise<void> {
  // Download läuft über ein signiertes Token und muss deshalb vor dem
  // globalen Auth-Hook stehen — sonst käme Bambu Studio nie an die Datei.
  app.get<{ Params: { id: string }; Querystring: { token?: string } }>(
    '/api/files/:id/download',
    async (request, reply) => {
      const id = Number(request.params.id);
      const token = request.query.token;
      const authorized = token ? verifyDownloadToken(id, token) : Boolean(currentUser(request));

      if (!authorized) return reply.code(403).send({ error: 'Link ungültig oder abgelaufen' });

      const file = db.prepare('SELECT * FROM files WHERE id = ?').get(id) as FileRow | undefined;
      if (!file) return reply.code(404).send({ error: 'Datei nicht gefunden' });

      // Umlaute überstehen einen reinen filename="…"-Parameter nicht: der Header
      // wird als latin-1 gelesen. Deshalb zusätzlich die kodierte Fassung nach
      // RFC 5987 — daran halten sich Browser wie auch der BambuGarden-Helfer.
      const name = safeName(file.orig_name);
      const ascii = name.replace(/[^\x20-\x7e]/g, '_');

      reply
        .header('Content-Type', 'application/octet-stream')
        .header('Content-Length', String(file.size))
        .header(
          'Content-Disposition',
          `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
        );
      return reply.send(createReadStream(join(config.filesDir, file.filename)));
    },
  );

  app.register(async (secured) => {
    secured.addHook('preHandler', requireUser);

    secured.get<{ Querystring: { search?: string; tag?: string; favorites?: string; sort?: string } }>(
      '/api/models',
      async (request) => {
        const { search = '', tag = '', favorites, sort = 'recent' } = request.query;
        const userId = request.user!.id;

        const where: string[] = [];
        const params: unknown[] = [userId];

        if (search.trim()) {
          where.push('(m.title LIKE ? OR m.description LIKE ? OR m.designer LIKE ?)');
          const like = `%${search.trim()}%`;
          params.push(like, like, like);
        }
        if (tag.trim()) {
          where.push(
            'EXISTS (SELECT 1 FROM model_tags mt JOIN tags t ON t.id = mt.tag_id WHERE mt.model_id = m.id AND t.name = ?)',
          );
          params.push(tag.trim());
        }
        if (favorites === '1') where.push('fav.model_id IS NOT NULL');

        const order =
          sort === 'title' ? 'm.title COLLATE NOCASE ASC' : sort === 'oldest' ? 'm.created_at ASC' : 'm.updated_at DESC';

        const models = db
          .prepare(
            `SELECT m.id, m.title, m.description, m.source_url, m.designer, m.license, m.thumb,
                    m.created_at, m.updated_at, m.created_by,
                    u.display_name AS created_by_name,
                    (fav.model_id IS NOT NULL) AS is_favorite,
                    (SELECT COUNT(*) FROM files f WHERE f.model_id = m.id) AS file_count,
                    (SELECT COUNT(*) FROM files f WHERE f.model_id = m.id AND f.kind = '3mf') AS print_ready,
                    (SELECT COUNT(*) FROM prints p WHERE p.model_id = m.id AND p.status = 'finished') AS print_count,
                    -- Datei, die "In Bambu Studio öffnen" aus der Übersicht nimmt:
                    -- fertig geslicte 3MF vor G-Code vor roher STL.
                    (SELECT f.id FROM files f
                      WHERE f.model_id = m.id AND f.kind IN ('3mf', 'gcode', 'stl')
                      ORDER BY CASE f.kind WHEN '3mf' THEN 0 WHEN 'gcode' THEN 1 ELSE 2 END, f.id
                      LIMIT 1) AS open_file_id
               FROM models m
               LEFT JOIN users u ON u.id = m.created_by
               LEFT JOIN favorites fav ON fav.model_id = m.id AND fav.user_id = ?
              ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
              ORDER BY ${order}`,
          )
          .all(...params) as any[];

        for (const model of models) model.tags = tagsOf(model.id);
        return { models };
      },
    );

    secured.get('/api/tags', async () => {
      const tags = db
        .prepare(
          `SELECT t.name, COUNT(mt.model_id) AS count
             FROM tags t LEFT JOIN model_tags mt ON mt.tag_id = t.id
            GROUP BY t.id HAVING count > 0 ORDER BY count DESC, t.name`,
        )
        .all();
      return { tags };
    });

    secured.get<{ Params: { id: string } }>('/api/models/:id', async (request, reply) => {
      const id = Number(request.params.id);
      const model = db
        .prepare(
          `SELECT m.*, u.display_name AS created_by_name,
                  (SELECT COUNT(*) FROM favorites f WHERE f.model_id = m.id AND f.user_id = ?) AS is_favorite
             FROM models m LEFT JOIN users u ON u.id = m.created_by WHERE m.id = ?`,
        )
        .get(request.user!.id, id) as any;
      if (!model) return reply.code(404).send({ error: 'Model nicht gefunden' });

      const files = (db.prepare('SELECT * FROM files WHERE model_id = ? ORDER BY id').all(id) as FileRow[]).map(
        (f) => ({ ...f, meta: JSON.parse(f.meta) }),
      );
      const prints = db
        .prepare(
          `SELECT p.*, pr.name AS printer_name FROM prints p
             LEFT JOIN printers pr ON pr.id = p.printer_id
            WHERE p.model_id = ? ORDER BY p.started_at DESC LIMIT 20`,
        )
        .all(id);

      return { model: { ...model, tags: tagsOf(id) }, files, prints };
    });

    secured.post<{ Body: { title?: string; description?: string; sourceUrl?: string; designer?: string; license?: string; tags?: string[] } }>(
      '/api/models',
      async (request, reply) => {
        const title = request.body?.title?.trim();
        if (!title) return reply.code(400).send({ error: 'Titel erforderlich' });

        const result = db
          .prepare(
            'INSERT INTO models (title, description, source_url, designer, license, created_by) VALUES (?, ?, ?, ?, ?, ?)',
          )
          .run(
            title,
            request.body?.description ?? '',
            request.body?.sourceUrl || null,
            request.body?.designer || null,
            request.body?.license || null,
            request.user!.id,
          );

        const id = Number(result.lastInsertRowid);
        if (request.body?.tags?.length) setTags(id, request.body.tags);
        return { id };
      },
    );

    type ModelPatch = Partial<
      Record<'title' | 'description' | 'sourceUrl' | 'designer' | 'license' | 'notes', string>
    > & { tags?: string[]; thumbFileId?: number };

    secured.patch<{ Params: { id: string }; Body: ModelPatch }>('/api/models/:id', async (request, reply) => {
      const id = Number(request.params.id);
      const model = db.prepare('SELECT id FROM models WHERE id = ?').get(id);
      if (!model) return reply.code(404).send({ error: 'Model nicht gefunden' });

      const fields = {
        title: 'title',
        description: 'description',
        sourceUrl: 'source_url',
        designer: 'designer',
        license: 'license',
        notes: 'notes',
      } as const;

      for (const [key, column] of Object.entries(fields)) {
        const value = request.body?.[key as keyof typeof fields];
        if (value !== undefined) {
          db.prepare(`UPDATE models SET ${column} = ? WHERE id = ?`).run(value, id);
        }
      }
      if (Array.isArray(request.body?.tags)) setTags(id, request.body.tags);
      if (request.body?.thumbFileId) {
        const file = db.prepare('SELECT thumb FROM files WHERE id = ? AND model_id = ?').get(
          Number(request.body.thumbFileId),
          id,
        ) as { thumb: string | null } | undefined;
        if (file?.thumb) db.prepare('UPDATE models SET thumb = ? WHERE id = ?').run(file.thumb, id);
      }

      db.prepare("UPDATE models SET updated_at = datetime('now') WHERE id = ?").run(id);
      return { ok: true };
    });

    secured.delete<{ Params: { id: string } }>('/api/models/:id', async (request, reply) => {
      const id = Number(request.params.id);
      const model = db.prepare('SELECT created_by, thumb FROM models WHERE id = ?').get(id) as
        | { created_by: number | null; thumb: string | null }
        | undefined;
      if (!model) return reply.code(404).send({ error: 'Model nicht gefunden' });
      if (request.user!.role !== 'admin' && model.created_by !== request.user!.id) {
        return reply.code(403).send({ error: 'Nur der Ersteller oder ein Admin darf löschen' });
      }

      const files = db.prepare('SELECT id, filename, thumb FROM files WHERE model_id = ?').all(id) as {
        id: number;
        filename: string;
        thumb: string | null;
      }[];

      db.prepare('DELETE FROM models WHERE id = ?').run(id);

      for (const file of files) {
        await deleteFile(file.filename);
        await deleteMesh(file.id);
        if (file.thumb) await deleteThumbnail(file.thumb);
      }
      if (model.thumb) await deleteThumbnail(model.thumb);
      return { ok: true };
    });

    secured.post<{ Params: { id: string } }>('/api/models/:id/favorite', async (request) => {
      const id = Number(request.params.id);
      const userId = request.user!.id;
      const existing = db
        .prepare('SELECT 1 FROM favorites WHERE user_id = ? AND model_id = ?')
        .get(userId, id);

      if (existing) {
        db.prepare('DELETE FROM favorites WHERE user_id = ? AND model_id = ?').run(userId, id);
        return { favorite: false };
      }
      db.prepare('INSERT INTO favorites (user_id, model_id) VALUES (?, ?)').run(userId, id);
      return { favorite: true };
    });

    /**
     * Upload-Dialog. Zwei Modi:
     *   mode=project (Vorgabe) — alle Dateien landen in einem gemeinsamen Model
     *   mode=single            — jede Datei wird ein eigenes Model
     * Vorschaubilder kommen als Teile mit dem Feldnamen "thumbnail" und werden
     * über ihren Dateinamen (<Originalname>.png) der jeweiligen Datei zugeordnet.
     */
    secured.post<{ Body: unknown }>('/api/upload', async (request, reply) => {
      if (!request.isMultipart()) {
        return reply.code(400).send({ error: 'Multipart-Upload erwartet' });
      }

      const userId = request.user!.id;
      const fields: Record<string, string> = {};
      const uploads: { buffer: Buffer; name: string }[] = [];
      const thumbs = new Map<string, Buffer>();

      for await (const part of request.parts()) {
        if (part.type === 'file') {
          const buffer = await part.toBuffer();
          if (!buffer.length) continue;

          if (part.fieldname === 'thumbnail') {
            thumbs.set((part.filename ?? '').replace(/\.png$/i, ''), buffer);
          } else {
            uploads.push({ buffer, name: part.filename || 'unbenannt' });
          }
        } else {
          fields[part.fieldname] = String(part.value);
        }
      }

      if (!uploads.length) return reply.code(400).send({ error: 'Keine Datei empfangen' });

      if (fields.mode === 'single') {
        const created: { id: number; title: string }[] = [];

        for (const upload of uploads) {
          const title = titleFromFilename(upload.name);
          // Der eingegebene Titel gilt nur, wenn genau eine Datei hochgeladen wird.
          const modelId = createModel(
            userId,
            uploads.length === 1 && fields.title?.trim() ? fields.title.trim() : title,
            fields,
          );
          await ingest(modelId, userId, upload.buffer, upload.name, thumbs.get(upload.name));
          created.push({ id: modelId, title });
        }

        return { mode: 'single', models: created, id: created.length === 1 ? created[0].id : null };
      }

      const modelId = createModel(
        userId,
        fields.title?.trim() || titleFromFilename(uploads[0].name),
        fields,
      );

      for (const upload of uploads) {
        await ingest(modelId, userId, upload.buffer, upload.name, thumbs.get(upload.name));
      }

      return { mode: 'project', id: modelId, files: uploads.length };
    });

    /** Weitere Dateien zu einem bestehenden Model. */
    secured.post<{ Params: { id: string } }>('/api/models/:id/files', async (request, reply) => {
      const modelId = Number(request.params.id);
      if (!db.prepare('SELECT 1 FROM models WHERE id = ?').get(modelId)) {
        return reply.code(404).send({ error: 'Model nicht gefunden' });
      }
      if (!request.isMultipart()) return reply.code(400).send({ error: 'Multipart-Upload erwartet' });

      const added: FileRow[] = [];
      for await (const part of request.parts()) {
        if (part.type !== 'file') continue;
        const buffer = await part.toBuffer();
        if (!buffer.length) continue;
        added.push(await ingest(modelId, request.user!.id, buffer, part.filename || 'unbenannt'));
      }
      return { added: added.length };
    });

    secured.delete<{ Params: { id: string } }>('/api/files/:id', async (request, reply) => {
      const id = Number(request.params.id);
      const file = db.prepare('SELECT * FROM files WHERE id = ?').get(id) as FileRow | undefined;
      if (!file) return reply.code(404).send({ error: 'Datei nicht gefunden' });

      db.prepare('DELETE FROM files WHERE id = ?').run(id);
      await deleteFile(file.filename);
      await deleteMesh(file.id);

      // Model-Vorschau zurücksetzen, wenn sie an dieser Datei hing.
      if (file.thumb) {
        db.prepare('UPDATE models SET thumb = NULL WHERE id = ? AND thumb = ?').run(
          file.model_id,
          file.thumb,
        );
        await deleteThumbnail(file.thumb);
      }
      return { ok: true };
    });

    /**
     * Signierter Link zum Öffnen in Bambu Studio. Das Token ist zeitlich
     * begrenzt, weil der Link den Cookie-Schutz umgeht.
     */
    secured.post<{ Params: { id: string } }>('/api/files/:id/share', async (request, reply) => {
      const id = Number(request.params.id);
      const file = db.prepare('SELECT id, orig_name FROM files WHERE id = ?').get(id) as
        | { id: number; orig_name: string }
        | undefined;
      if (!file) return reply.code(404).send({ error: 'Datei nicht gefunden' });

      const token = createDownloadToken(id);
      const downloadUrl = absoluteUrl(`/api/files/${id}/download?token=${token}`, originOf(request));

      return {
        downloadUrl,
        bambuStudioUrl: bambuStudioUrl(downloadUrl, file.orig_name),
        expiresInMinutes: 120,
      };
    });

    /**
     * Dreiecksnetz für die 3D-Vorschau. Das Extrahieren aus einer großen 3MF
     * kostet spürbar Zeit, deshalb wird das Ergebnis im Volume zwischengelegt.
     */
    secured.get<{ Params: { id: string } }>('/api/files/:id/mesh', async (request, reply) => {
      const id = Number(request.params.id);
      const file = db.prepare('SELECT id, kind, filename FROM files WHERE id = ?').get(id) as
        | { id: number; kind: string; filename: string }
        | undefined;
      if (!file) return reply.code(404).send({ error: 'Datei nicht gefunden' });
      if (file.kind !== 'stl' && file.kind !== '3mf') {
        return reply.code(415).send({ error: 'Für diesen Dateityp gibt es keine 3D-Vorschau' });
      }

      const cachePath = join(config.meshDir, `${file.id}.bgm`);
      const sendBinary = (payload: Buffer | ReturnType<typeof createReadStream>) =>
        reply
          .header('Content-Type', 'application/octet-stream')
          .header('Cache-Control', 'private, max-age=86400')
          .send(payload);

      if (existsSync(cachePath)) return sendBinary(createReadStream(cachePath));

      // Erst rechnen, dann Header setzen: im Fehlerfall muss noch JSON
      // gesendet werden können, damit die Oberfläche aufs Bild zurückfallen kann.
      let mesh: Buffer;
      try {
        mesh = extractMesh(file.kind, await readFile(join(config.filesDir, file.filename)));
      } catch (error) {
        request.log.warn({ err: error, fileId: id }, '3D-Vorschau konnte nicht erzeugt werden');
        return reply.code(422).send({ error: (error as Error).message });
      }

      await writeFile(cachePath, mesh).catch(() => undefined);
      return sendBinary(mesh);
    });

    secured.get<{ Params: { name: string } }>('/api/thumbs/:name', async (request, reply) => {
      const name = request.params.name;
      if (!/^[A-Za-z0-9._-]+$/.test(name)) return reply.code(400).send({ error: 'Ungültiger Name' });

      reply.header('Cache-Control', 'private, max-age=86400');
      reply.type(name.endsWith('.jpg') ? 'image/jpeg' : 'image/png');
      return reply.send(createReadStream(join(config.thumbsDir, name)));
    });
  });
}
