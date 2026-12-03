import { createReadStream, existsSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createGunzip } from 'node:zlib';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { currentUser, requireUser } from '../lib/auth.js';
import {
  createModel,
  ingest,
  ingestZipIntoModel,
  setTags,
  tagsOf,
  titleFromFilename,
  type FileRow,
} from '../lib/library.js';
import { extractMesh, stlToThreeMf } from '../lib/mesh.js';
import { absoluteUrl, bambuStudioUrl, createDownloadToken, verifyDownloadToken } from '../lib/share.js';
import { deleteFile, deleteMesh, deleteThumbnail, meshCachePath, safeName } from '../lib/storage.js';

function originOf(request: FastifyRequest): string {
  const proto = (request.headers['x-forwarded-proto'] as string)?.split(',')[0] ?? request.protocol;
  const host = (request.headers['x-forwarded-host'] as string)?.split(',')[0] ?? request.headers.host;
  return `${proto}://${host}`;
}

export async function modelRoutes(app: FastifyInstance): Promise<void> {
  // Download läuft über ein signiertes Token und muss deshalb vor dem
  // globalen Auth-Hook stehen — sonst käme Bambu Studio nie an die Datei.
  app.get<{ Params: { id: string }; Querystring: { token?: string; as?: string } }>(
    '/api/files/:id/download',
    async (request, reply) => {
      const id = Number(request.params.id);
      const token = request.query.token;
      const authorized = token ? verifyDownloadToken(id, token) : Boolean(currentUser(request));

      if (!authorized) return reply.code(403).send({ error: 'Link ungültig oder abgelaufen' });

      const file = db.prepare('SELECT * FROM files WHERE id = ?').get(id) as FileRow | undefined;
      if (!file) return reply.code(404).send({ error: 'Datei nicht gefunden' });

      // Für bambustudio://: Bambu Studio lädt dort nur 3MF, eine STL kommt
      // deshalb verpackt als 3MF mit gleichem Namen heraus.
      if (request.query.as === '3mf' && file.kind === 'stl') {
        const base = safeName(file.orig_name).replace(/\.stl$/i, '');
        let wrapped: Buffer;
        try {
          wrapped = stlToThreeMf(await readFile(join(config.filesDir, file.filename)), base);
        } catch (err) {
          return reply.code(422).send({ error: (err as Error).message });
        }
        const name = `${base}.3mf`;
        return reply
          .header('Content-Type', 'model/3mf')
          .header(
            'Content-Disposition',
            `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`,
          )
          .send(wrapped);
      }

      // Umlaute überstehen einen reinen filename="…"-Parameter nicht: der Header
      // wird als latin-1 gelesen. Deshalb zusätzlich die kodierte Fassung nach
      // RFC 5987 — daran halten sich Browser wie auch der BambuGarden-Helfer.
      const name = safeName(file.orig_name);
      const ascii = name.replace(/[^\x20-\x7e]/g, '_');
      const mime = /\.3mf$/i.test(name)
        ? 'model/3mf'
        : /\.stl$/i.test(name)
          ? 'model/stl'
          : /\.(gcode|bgcode)$/i.test(name)
            ? 'text/x.gcode'
            : 'application/octet-stream';

      const isGzip = file.filename.endsWith('.gz');
      reply
        .header('Content-Type', mime)
        .header(
          'Content-Disposition',
          `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
        );
      if (!isGzip) reply.header('Content-Length', String(file.size));
      const stream = createReadStream(join(config.filesDir, file.filename));
      return reply.send(isGzip ? stream.pipe(createGunzip()) : stream);
    },
  );

  app.register(async (secured) => {
    secured.addHook('preHandler', requireUser);

    secured.get<{ Querystring: { search?: string; tag?: string; collection?: string; favorites?: string; sort?: string } }>(
      '/api/models',
      async (request) => {
        const { search = '', tag = '', collection = '', favorites, sort = 'recent' } = request.query;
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
        const collectionId = Number(collection);
        if (Number.isInteger(collectionId) && collectionId > 0) {
          where.push(
            'EXISTS (SELECT 1 FROM collection_models cm WHERE cm.model_id = m.id AND cm.collection_id = ?)',
          );
          params.push(collectionId);
        }
        if (favorites === '1') where.push('fav.model_id IS NOT NULL');

        const order =
          sort === 'title'
            ? 'm.title COLLATE NOCASE ASC'
            : sort === 'oldest'
              ? 'm.created_at ASC'
              : sort === 'prints'
                ? 'print_count DESC, m.updated_at DESC'
                : 'm.updated_at DESC';

        const models = db
          .prepare(
            `SELECT m.id, m.title, m.description, m.source_url, m.designer, m.license, m.thumb,
                    m.created_at, m.updated_at, m.created_by,
                    u.display_name AS created_by_name,
                    (fav.model_id IS NOT NULL) AS is_favorite,
                    (SELECT COUNT(*) FROM files f WHERE f.model_id = m.id) AS file_count,
                    (SELECT COUNT(*) FROM files f WHERE f.model_id = m.id AND f.kind = '3mf') AS print_ready,
                    (SELECT COUNT(*) FROM prints p WHERE p.model_id = m.id AND p.status = 'finished') AS print_count,
                    -- Für Sammlungs-Abzeichen und den Filter „ohne Sammlung“.
                    (SELECT json_group_array(cm.collection_id) FROM collection_models cm
                      WHERE cm.model_id = m.id) AS collection_ids,
                    -- Herkunft für den Filter „Quelle“: Datei mit MakerWorld-Steckbrief oder MakerWorld-Link.
                    (EXISTS (SELECT 1 FROM files f WHERE f.model_id = m.id AND f.kind = '3mf'
                              AND json_type(f.meta, '$.makerworld') = 'object')
                      OR COALESCE(m.source_url, '') LIKE '%makerworld.com%') AS from_makerworld,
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

        for (const model of models) {
          model.tags = tagsOf(model.id);
          model.collection_ids = JSON.parse(model.collection_ids ?? '[]');
        }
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
          `SELECT p.*, pr.name AS printer_name, f.orig_name AS file_name
             FROM prints p
             LEFT JOIN printers pr ON pr.id = p.printer_id
             LEFT JOIN files f ON f.id = p.file_id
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

      const ingestOrUnpack = async (modelId: number, upload: { buffer: Buffer; name: string }) => {
        if (/\.zip$/i.test(upload.name)) {
          const count = await ingestZipIntoModel(modelId, userId, upload.buffer);
          if (count > 0) return count;
        }
        await ingest(modelId, userId, upload.buffer, upload.name, thumbs.get(upload.name));
        return 1;
      };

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
          await ingestOrUnpack(modelId, upload);
          created.push({ id: modelId, title });
        }

        return { mode: 'single', models: created, id: created.length === 1 ? created[0].id : null };
      }

      const modelId = createModel(
        userId,
        fields.title?.trim() || titleFromFilename(uploads[0].name),
        fields,
      );

      let totalFiles = 0;
      for (const upload of uploads) {
        totalFiles += await ingestOrUnpack(modelId, upload);
      }

      return { mode: 'project', id: modelId, files: totalFiles };
    });

    /** Weitere Dateien zu einem bestehenden Model. */
    secured.post<{ Params: { id: string } }>('/api/models/:id/files', async (request, reply) => {
      const modelId = Number(request.params.id);
      if (!db.prepare('SELECT 1 FROM models WHERE id = ?').get(modelId)) {
        return reply.code(404).send({ error: 'Model nicht gefunden' });
      }
      if (!request.isMultipart()) return reply.code(400).send({ error: 'Multipart-Upload erwartet' });

      let added = 0;
      for await (const part of request.parts()) {
        if (part.type !== 'file') continue;
        const buffer = await part.toBuffer();
        if (!buffer.length) continue;
        const filename = part.filename || 'unbenannt';
        if (/\.zip$/i.test(filename)) {
          const unpacked = await ingestZipIntoModel(modelId, request.user!.id, buffer);
          if (unpacked > 0) {
            added += unpacked;
            continue;
          }
        }
        await ingest(modelId, request.user!.id, buffer, filename);
        added += 1;
      }
      return { added };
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
      const file = db.prepare('SELECT id, orig_name, kind FROM files WHERE id = ?').get(id) as
        | { id: number; orig_name: string; kind: string }
        | undefined;
      if (!file) return reply.code(404).send({ error: 'Datei nicht gefunden' });

      const token = createDownloadToken(id);
      const downloadUrl = absoluteUrl(`/api/files/${id}/download?token=${token}`, originOf(request));

      // Bambu Studio nimmt über bambustudio:// nur 3MF an. Der Helfer und der
      // Direkt-Download bekommen weiter die echte STL.
      const studio =
        file.kind === 'stl'
          ? bambuStudioUrl(`${downloadUrl}&as=3mf`, file.orig_name.replace(/\.stl$/i, '') + '.3mf')
          : bambuStudioUrl(downloadUrl, file.orig_name);

      return {
        downloadUrl,
        bambuStudioUrl: studio,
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

      const cachePath = meshCachePath(file.id);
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
      reply.type(
        name.endsWith('.jpg') || name.endsWith('.jpeg')
          ? 'image/jpeg'
          : name.endsWith('.webp')
            ? 'image/webp'
            : 'image/png',
      );
      return reply.send(createReadStream(join(config.thumbsDir, name)));
    });
  });
}
