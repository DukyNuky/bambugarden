/**
 * Gemeinsame Bausteine der Bibliothek: ein Model anlegen, eine Datei
 * einlagern, Tags setzen. Wird vom Upload-Dialog genutzt und vom Import
 * eines Wunsches — beide legen am Ende dieselben Zeilen an.
 */

import { createHash } from 'node:crypto';
import AdmZip from 'adm-zip';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { detectKind, parseStl, parseThreeMf } from './parse.js';
import { deleteFile, deleteThumbnail, safeName, storeBuffer, storeThumbnail } from './storage.js';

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
  const file = await prepareFile(buffer, originalName, clientThumb);
  return attachFile(modelId, userId, originalName, file);
}

async function prepareFile(buffer: Buffer, originalName: string, clientThumb?: Buffer) {
  const kind = detectKind(originalName);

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

  try {
    return { kind, meta, thumb, stored: await storeBuffer(buffer, originalName) };
  } catch (error) {
    if (thumb) await deleteThumbnail(thumb);
    throw error;
  }
}

function attachFile(
  modelId: number, userId: number | null, originalName: string,
  { kind, meta, thumb, stored }: Awaited<ReturnType<typeof prepareFile>>,
): FileRow {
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
  userId: number | null,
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

/** Prüft, ob ein Puffer eine lesbare STL- oder 3MF-Datei ist. */
export function isPrintableFile(name: string, data: Buffer): boolean {
  if (/\.stl$/i.test(name)) {
    if (data.length >= 84 && 84 + 50 * data.readUInt32LE(80) === data.length) return true;
    return /^\s*solid\b/i.test(data.toString('ascii', 0, 256))
      && /endsolid\b/i.test(data.toString('ascii', Math.max(0, data.length - 1024)));
  }
  if (!/\.3mf$/i.test(name)) return false;
  try {
    return new AdmZip(data).getEntries().some(entry => /^3d\/.*\.model$/i.test(entry.entryName));
  } catch {
    return false;
  }
}

/** Ein kompletter Download entspricht genau einem Druckprofil in der Bibliothek. */
export async function archiveProfile(
  buffer: Buffer, name: string, title: string, designer: string,
  userId: number | null = null, tag = 'MakerWorld', sourceUrl = '',
) {
  const hash = createHash('sha256').update(buffer).digest('hex');
  const lookup = db.prepare('SELECT model_id AS id FROM files WHERE sha256 = ? LIMIT 1');
  const existing = () => lookup.get(hash) as { id: number } | undefined;
  const found = existing();
  if (found) return found;

  const file = await prepareFile(buffer, name);
  let attached = false;
  try {
    const result = db.transaction(() => {
      const duplicate = existing();
      if (duplicate) return { id: duplicate.id, created: false };
      const id = createModel(userId, title || titleFromFilename(name), { designer, tags: tag, sourceUrl });
      attachFile(id, userId, name, file);
      return { id, created: true };
    }).immediate();
    attached = result.created;
    return { id: result.id };
  } finally {
    if (!attached) {
      await deleteFile(file.stored.filename);
      if (file.thumb) await deleteThumbnail(file.thumb);
    }
  }
}

/**
 * Entpackt alle lesbaren STL-, 3MF- und G-Code-Dateien aus einem ZIP-Puffer
 * und hängt sie an ein bestehendes Modell an. Gibt die Anzahl der angehängten
 * Dateien zurück (0, wenn das ZIP keine Druckdateien enthält).
 */
export async function ingestZipIntoModel(
  modelId: number,
  userId: number | null,
  buffer: Buffer,
): Promise<number> {
  let zip: AdmZip;
  try {
    zip = new AdmZip(buffer);
  } catch {
    return 0;
  }

  const maxTotalBytes = Math.max(config.maxUploadMb * 1024 * 1024 * 2, 128 * 1024 * 1024);
  const maxFiles = 100;

  type Candidate = { entryPath: string; baseName: string; data: Buffer; hash: string };
  const candidates: Candidate[] = [];
  let previewImage: { score: number; data: Buffer } | null = null;
  let totalBytes = 0;

  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) continue;
    const rawPath = entry.entryName.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!rawPath || rawPath.includes('..')) continue;
    const segments = rawPath.split('/').filter(Boolean);
    if (segments.some(seg => seg === '__MACOSX' || seg.startsWith('.'))) continue;
    const baseName = segments[segments.length - 1] ?? '';
    if (!baseName) continue;

    const isPrintExt = /\.(stl|3mf|gcode|bgcode)$/i.test(baseName);
    if (isPrintExt) {
      if (candidates.length >= maxFiles) continue;
      if (entry.header.size > config.maxUploadMb * 1024 * 1024) continue;
      const data = entry.getData();
      totalBytes += data.length;
      if (totalBytes > maxTotalBytes) {
        throw new Error('Entpacktes ZIP überschreitet das Größenlimit');
      }
      if (/\.(stl|3mf)$/i.test(baseName) && !isPrintableFile(baseName, data)) continue;
      const hash = createHash('sha256').update(data).digest('hex');
      candidates.push({ entryPath: rawPath, baseName, data, hash });
    } else if (/\.(png|jpe?g|webp)$/i.test(baseName) && entry.header.size > 0 && entry.header.size <= 10 * 1024 * 1024) {
      const lower = rawPath.toLowerCase();
      const score = /(preview|cover|thumb|display|render)/.test(lower) ? 3 : lower.includes('images/') ? 2 : 1;
      if (!previewImage || score > previewImage.score) {
        previewImage = { score, data: entry.getData() };
      }
    }
  }

  if (candidates.length === 0) return 0;

  const uniqueMap = new Map<string, Candidate>();
  for (const c of candidates) {
    if (!uniqueMap.has(c.hash)) uniqueMap.set(c.hash, c);
  }
  const unique = [...uniqueMap.values()].sort((a, b) => {
    const rank = (n: string) => (/\.3mf$/i.test(n) ? 0 : /\.(gcode|bgcode)$/i.test(n) ? 1 : 2);
    const diff = rank(a.baseName) - rank(b.baseName);
    if (diff !== 0) return diff;
    return a.entryPath.localeCompare(b.entryPath, 'de', { numeric: true, sensitivity: 'base' });
  });

  const baseCounts = new Map<string, number>();
  for (const c of unique) {
    const key = c.baseName.toLowerCase();
    baseCounts.set(key, (baseCounts.get(key) ?? 0) + 1);
  }

  const prepared: { displayName: string; file: Awaited<ReturnType<typeof prepareFile>> }[] = [];
  let fallbackThumb: string | null = null;
  let attached = false;

  try {
    for (const c of unique) {
      const parts = c.entryPath.split('/').filter(Boolean);
      const displayName = (baseCounts.get(c.baseName.toLowerCase()) ?? 0) > 1 && parts.length > 1
        ? `${parts[parts.length - 2]} - ${c.baseName}`
        : c.baseName;
      prepared.push({ displayName, file: await prepareFile(c.data, displayName) });
    }

    const hasThumb = prepared.some(p => Boolean(p.file.thumb));
    if (!hasThumb && previewImage) {
      try {
        fallbackThumb = await storeThumbnail(previewImage.data);
      } catch {
        fallbackThumb = null;
      }
    }

    db.transaction(() => {
      for (const item of prepared) {
        attachFile(modelId, userId, item.displayName, item.file);
      }
      if (fallbackThumb) {
        db.prepare("UPDATE models SET thumb = ? WHERE id = ? AND (thumb IS NULL OR thumb = '')")
          .run(fallbackThumb, modelId);
      }
    }).immediate();

    attached = true;
    return prepared.length;
  } finally {
    if (!attached) {
      for (const item of prepared) {
        await deleteFile(item.file.stored.filename);
        if (item.file.thumb) await deleteThumbnail(item.file.thumb);
      }
      if (fallbackThumb) await deleteThumbnail(fallbackThumb);
    }
  }
}

/**
 * Entpackt ein ZIP-Archiv einer 3D-Druck-Plattform und legt alle enthaltenen
 * STL-/3MF-Dateien als ein gemeinsames Projekt (mit mehreren Platten/Teilen) an.
 */
export async function archiveZip(
  buffer: Buffer,
  zipName: string,
  options: { userId?: number | null; tag?: string; sourceUrl?: string } = {},
): Promise<{ id: number; fileCount: number }> {
  const userId = options.userId ?? null;
  const tag = options.tag ?? '';
  const sourceUrl = options.sourceUrl ?? '';

  let zip: AdmZip;
  try {
    zip = new AdmZip(buffer);
  } catch {
    throw new Error('ZIP-Archiv ist beschädigt oder nicht lesbar');
  }

  const maxTotalBytes = Math.max(config.maxUploadMb * 1024 * 1024 * 2, 128 * 1024 * 1024);
  const maxFiles = 100;

  type Candidate = { entryPath: string; baseName: string; data: Buffer; hash: string };
  const candidates: Candidate[] = [];
  let previewImage: { score: number; data: Buffer } | null = null;
  let totalBytes = 0;

  for (const entry of zip.getEntries()) {
    if (entry.isDirectory) continue;
    const rawPath = entry.entryName.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!rawPath || rawPath.includes('..')) continue;
    const segments = rawPath.split('/').filter(Boolean);
    if (segments.some(seg => seg === '__MACOSX' || seg.startsWith('.'))) continue;
    const baseName = segments[segments.length - 1] ?? '';
    if (!baseName) continue;

    if (/\.(stl|3mf)$/i.test(baseName)) {
      if (candidates.length >= maxFiles) continue;
      if (entry.header.size > config.maxUploadMb * 1024 * 1024) continue;
      const data = entry.getData();
      totalBytes += data.length;
      if (totalBytes > maxTotalBytes) {
        throw new Error('Entpacktes ZIP überschreitet das Größenlimit');
      }
      if (!isPrintableFile(baseName, data)) continue;
      const hash = createHash('sha256').update(data).digest('hex');
      candidates.push({ entryPath: rawPath, baseName, data, hash });
    } else if (/\.(png|jpe?g|webp)$/i.test(baseName) && entry.header.size > 0 && entry.header.size <= 10 * 1024 * 1024) {
      const lower = rawPath.toLowerCase();
      const score = /(preview|cover|thumb|display|render)/.test(lower) ? 3 : lower.includes('images/') ? 2 : 1;
      if (!previewImage || score > previewImage.score) {
        previewImage = { score, data: entry.getData() };
      }
    }
  }

  if (candidates.length === 0) {
    throw new Error('ZIP enthält keine lesbaren STL- oder 3MF-Dateien');
  }

  // Duplikate innerhalb derselben ZIP anhand des Inhalts vermeiden und sinnvoll sortieren
  // (3MF-Platten zuerst, dann alphabetisch/natürlich nach Dateiname).
  const uniqueMap = new Map<string, Candidate>();
  for (const c of candidates) {
    if (!uniqueMap.has(c.hash)) uniqueMap.set(c.hash, c);
  }
  const unique = [...uniqueMap.values()].sort((a, b) => {
    const aIs3mf = /\.3mf$/i.test(a.baseName) ? 0 : 1;
    const bIs3mf = /\.3mf$/i.test(b.baseName) ? 0 : 1;
    if (aIs3mf !== bIs3mf) return aIs3mf - bIs3mf;
    return a.entryPath.localeCompare(b.entryPath, 'de', { numeric: true, sensitivity: 'base' });
  });

  // Prüfen, ob exakt diese Dateien bereits in einem Modell liegen (Wiederholungs-Download).
  const lookup = db.prepare('SELECT model_id AS id FROM files WHERE sha256 = ? LIMIT 1');
  const existingModelIds = unique
    .map(c => (lookup.get(c.hash) as { id: number } | undefined)?.id)
    .filter((id): id is number => id !== undefined);
  if (existingModelIds.length === unique.length) {
    return { id: existingModelIds[0], fileCount: unique.length };
  }

  // Bei doppelten Dateinamen in verschiedenen Unterordnern den Ordnernamen voranstellen.
  const baseCounts = new Map<string, number>();
  for (const c of unique) {
    const key = c.baseName.toLowerCase();
    baseCounts.set(key, (baseCounts.get(key) ?? 0) + 1);
  }

  const prepared: { displayName: string; file: Awaited<ReturnType<typeof prepareFile>> }[] = [];
  let fallbackThumb: string | null = null;
  let attached = false;

  try {
    for (const c of unique) {
      const parts = c.entryPath.split('/').filter(Boolean);
      const displayName = (baseCounts.get(c.baseName.toLowerCase()) ?? 0) > 1 && parts.length > 1
        ? `${parts[parts.length - 2]} - ${c.baseName}`
        : c.baseName;
      prepared.push({ displayName, file: await prepareFile(c.data, displayName) });
    }

    const hasThumb = prepared.some(p => Boolean(p.file.thumb));
    if (!hasThumb && previewImage) {
      try {
        fallbackThumb = await storeThumbnail(previewImage.data);
      } catch {
        fallbackThumb = null;
      }
    }

    const result = db.transaction(() => {
      const id = createModel(userId, titleFromFilename(zipName), { tags: tag, sourceUrl });
      for (const item of prepared) {
        attachFile(id, userId, item.displayName, item.file);
      }
      if (fallbackThumb) {
        db.prepare("UPDATE models SET thumb = ? WHERE id = ? AND (thumb IS NULL OR thumb = '')")
          .run(fallbackThumb, id);
      }
      return { id, created: true };
    }).immediate();

    attached = result.created;
    return { id: result.id, fileCount: prepared.length };
  } finally {
    if (!attached) {
      for (const item of prepared) {
        await deleteFile(item.file.stored.filename);
        if (item.file.thumb) await deleteThumbnail(item.file.thumb);
      }
      if (fallbackThumb) await deleteThumbnail(fallbackThumb);
    }
  }
}
