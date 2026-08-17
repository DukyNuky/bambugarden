/**
 * Gemeinsame Bausteine der Bibliothek: ein Model anlegen, eine Datei
 * einlagern, Tags setzen. Wird vom Upload-Dialog genutzt und vom Import
 * eines Wunsches — beide legen am Ende dieselben Zeilen an.
 */

import { db } from '../db/index.js';
import { detectKind, parseStl, parseThreeMf } from './parse.js';
import { safeName, storeBuffer, storeThumbnail } from './storage.js';

export type FileRow = {
  id: number;
  model_id: number;
  filename: string;
  orig_name: string;
  kind: string;
  size: number;
  thumb: string | null;
  meta: string;
};

export function setTags(modelId: number, tags: string[]): void {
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

export function tagsOf(modelId: number): string[] {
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
export async function ingest(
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

export function createModel(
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

export function titleFromFilename(name: string): string {
  return (
    name
      .replace(/\.gcode\.3mf$/i, '')
      .replace(/\.[^.]+$/, '')
      .replace(/[_]+/g, ' ')
      .trim() || name
  );
}
