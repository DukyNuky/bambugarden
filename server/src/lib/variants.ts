/**
 * MakerWorld-Varianten: Dateien desselben Designs (gleiche DesignModelId —
 * weitere Druckprofile oder angepasste Fassungen) gehören in ein Model.
 * Neue Importe hängt library.ts gleich richtig ein; hier liegt das Aufräumen
 * des Bestands und das einmalige Nachtragen der Kennungen älterer Dateien.
 */

import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import AdmZip from 'adm-zip';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { fillModelFromMakerworld, titleFromFilename } from './library.js';
import { makerworldMeta, rootModelEntry, type MakerworldMeta } from './parse.js';
import { deleteFile, deleteMesh, deleteThumbnail } from './storage.js';

export type VariantModel = { id: number; title: string; files: number; prints: number };

export type VariantGroup = {
  designModelId: string;
  /** Titel, den das zusammengeführte Model trägt. */
  title: string;
  keep: VariantModel;
  merge: VariantModel[];
};

export type TitleFix = { id: number; title: string; newTitle: string };

export type CleanupResult = {
  merged: number;
  removed: number;
  /** Byte-gleiche Dateien, die nach dem Zusammenführen doppelt im Model lagen. */
  duplicates: number;
  retitled: number;
  backup: string;
};

const DESIGN = "json_extract(f.meta, '$.makerworld.designModelId')";
const DESIGN_TITLE = "json_extract(f.meta, '$.makerworld.title')";

function modelsOfDesign(designModelId: string): VariantModel[] {
  return db
    .prepare(
      `SELECT m.id, m.title,
              (SELECT COUNT(*) FROM files x WHERE x.model_id = m.id) AS files,
              (SELECT COUNT(*) FROM prints p WHERE p.model_id = m.id) AS prints
         FROM models m
        WHERE m.id IN (SELECT f.model_id FROM files f WHERE ${DESIGN} = ?)
        ORDER BY m.id`,
    )
    .all(designModelId) as VariantModel[];
}

function designTitle(designModelId: string): string | null {
  const row = db
    .prepare(
      `SELECT ${DESIGN_TITLE} AS title FROM files f
        WHERE ${DESIGN} = ? AND COALESCE(${DESIGN_TITLE}, '') != ''
        ORDER BY f.id LIMIT 1`,
    )
    .get(designModelId) as { title: string } | undefined;
  return row?.title ?? null;
}

/** Wurde der Titel nur aus einem Dateinamen gebildet (und nie von Hand vergeben)? */
function isAutoTitle(title: string, fileNames: string[]): boolean {
  return fileNames.some((name) => titleFromFilename(name) === title);
}

/** „Clip(2)“ → „Clip“: Browser nummerieren wiederholte Downloads durch. */
function withoutCopyNumber(title: string): string {
  return title.replace(/\s*\(\d+\)$/, '').trim() || title;
}

/** Titel des zusammengeführten Models: der echte aus der 3MF, sonst der bisherige ohne Kopiernummer. */
function mergedTitle(current: string, fileNames: string[], designTitle: string | null): string {
  if (!isAutoTitle(current, fileNames)) return current;
  return designTitle || withoutCopyNumber(current);
}

function fileNamesOf(modelIds: number[]): string[] {
  return (
    db
      .prepare(`SELECT orig_name FROM files WHERE model_id IN (${modelIds.map(() => '?').join(',')})`)
      .all(...modelIds) as { orig_name: string }[]
  ).map((row) => row.orig_name);
}

function groupDesigns(): string[] {
  return (
    db
      .prepare(
        `SELECT ${DESIGN} AS design FROM files f
          WHERE ${DESIGN} IS NOT NULL
          GROUP BY design
         HAVING COUNT(DISTINCT f.model_id) > 1
          ORDER BY MIN(f.id)`,
      )
      .all() as { design: string }[]
  ).map((row) => row.design);
}

/** Designs, die über mehrere Models verteilt sind. Das älteste Model bleibt. */
export function variantGroups(): VariantGroup[] {
  return groupDesigns().map((design) => {
    const [keep, ...merge] = modelsOfDesign(design);
    const names = fileNamesOf([keep.id, ...merge.map((m) => m.id)]);
    return { designModelId: design, title: mergedTitle(keep.title, names, designTitle(design)), keep, merge };
  });
}

/** Models mit einem aus dem Dateinamen gebildeten Titel, obwohl die 3MF einen echten trägt. */
export function titleFixes(): TitleFix[] {
  const rows = db
    .prepare(
      `SELECT m.id, m.title, f.orig_name, ${DESIGN_TITLE} AS designTitle
         FROM models m JOIN files f ON f.model_id = m.id
        WHERE COALESCE(${DESIGN_TITLE}, '') != ''
        ORDER BY m.id, f.id`,
    )
    .all() as { id: number; title: string; orig_name: string; designTitle: string }[];

  const fixes = new Map<number, TitleFix>();
  for (const row of rows) {
    if (fixes.has(row.id) || row.title === row.designTitle) continue;
    if (titleFromFilename(row.orig_name) === row.title) {
      fixes.set(row.id, { id: row.id, title: row.title, newTitle: row.designTitle });
    }
  }
  return [...fixes.values()];
}

/**
 * Models zu einem zusammenführen. Dateien, Drucke und Wünsche ziehen um, Tags,
 * Favoriten und Sammlungen werden vereinigt, leere Felder aus den anderen
 * gefüllt. Gibt die Vorschaubilder der gelöschten Models zurück.
 */
function mergeInto(keep: number, others: number[], betterTitle: string | null): string[] {
  const list = others.map(() => '?').join(',');
  const thumbs = (
    db.prepare(`SELECT thumb FROM models WHERE id IN (${list}) AND thumb IS NOT NULL`).all(...others) as {
      thumb: string;
    }[]
  ).map((row) => row.thumb);

  for (const table of ['files', 'prints', 'wishlist']) {
    db.prepare(`UPDATE ${table} SET model_id = ? WHERE model_id IN (${list})`).run(keep, ...others);
  }
  db.prepare(
    `INSERT OR IGNORE INTO model_tags (model_id, tag_id) SELECT ?, tag_id FROM model_tags WHERE model_id IN (${list})`,
  ).run(keep, ...others);
  db.prepare(
    `INSERT OR IGNORE INTO favorites (user_id, model_id) SELECT user_id, ? FROM favorites WHERE model_id IN (${list})`,
  ).run(keep, ...others);
  db.prepare(
    `INSERT OR IGNORE INTO collection_models (collection_id, model_id, added_at)
     SELECT collection_id, ?, MIN(added_at) FROM collection_models WHERE model_id IN (${list}) GROUP BY collection_id`,
  ).run(keep, ...others);

  for (const column of ['description', 'source_url', 'designer', 'license', 'notes', 'thumb']) {
    const donor = `SELECT o.${column} FROM models o WHERE o.id IN (${list}) AND COALESCE(o.${column}, '') != '' ORDER BY o.id LIMIT 1`;
    db.prepare(
      `UPDATE models SET ${column} = (${donor})
        WHERE id = ? AND COALESCE(${column}, '') = '' AND EXISTS (${donor})`,
    ).run(...others, keep, ...others);
  }

  const { title } = db.prepare('SELECT title FROM models WHERE id = ?').get(keep) as { title: string };
  const next = mergedTitle(title, fileNamesOf([keep]), betterTitle);
  if (next !== title) db.prepare('UPDATE models SET title = ? WHERE id = ?').run(next, keep);

  db.prepare(`DELETE FROM models WHERE id IN (${list})`).run(...others);
  db.prepare("UPDATE models SET updated_at = datetime('now') WHERE id = ?").run(keep);
  return thumbs;
}

type DroppedFile = { id: number; filename: string; thumb: string | null };

/**
 * Byte-gleiche Dateien eines Models nur einmal behalten — sie entstehen, wenn
 * dieselbe Datei früher über zwei Wege importiert wurde. Drucke zeigen danach
 * auf die verbleibende Datei. Gibt die entfernten Zeilen zurück.
 */
function dropDuplicateFiles(modelId: number): DroppedFile[] {
  const first = 'SELECT MIN(k.id) FROM files k WHERE k.model_id = f.model_id AND k.sha256 = f.sha256';
  const dupes = db
    .prepare(`SELECT f.id, f.filename, f.thumb, (${first}) AS keepId FROM files f WHERE f.model_id = ? AND f.id != (${first})`)
    .all(modelId) as (DroppedFile & { keepId: number })[];

  for (const dupe of dupes) {
    db.prepare('UPDATE prints SET file_id = ? WHERE file_id = ?').run(dupe.keepId, dupe.id);
    db.prepare('DELETE FROM files WHERE id = ?').run(dupe.id);
  }
  return dupes;
}

function thumbInUse(name: string): boolean {
  return Boolean(
    db.prepare('SELECT 1 FROM files WHERE thumb = ? UNION ALL SELECT 1 FROM models WHERE thumb = ? LIMIT 1').get(name, name),
  );
}

/** Sicherung der Datenbank vor Eingriffen in den Bestand. */
async function backupDatabase(label: string): Promise<string> {
  const dir = join(config.dataDir, 'backups');
  mkdirSync(dir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const path = join(dir, `bambugarden-${stamp}-${label}.sqlite`);
  await db.backup(path);
  return path;
}

/** Varianten zusammenführen und automatisch vergebene Titel ersetzen. */
export async function cleanupLibrary(): Promise<CleanupResult> {
  const backup = await backupDatabase('vor-aufraeumen');
  const orphanThumbs: string[] = [];
  const dropped: DroppedFile[] = [];
  let merged = 0;
  let removed = 0;
  let retitled = 0;

  db.transaction(() => {
    for (const design of groupDesigns()) {
      // Frisch abfragen: Ein Model mit Dateien zweier Designs kann schon umgezogen sein.
      const [keep, ...others] = modelsOfDesign(design);
      if (!keep || others.length === 0) continue;
      orphanThumbs.push(...mergeInto(keep.id, others.map((m) => m.id), designTitle(design)));
      dropped.push(...dropDuplicateFiles(keep.id));
      merged += 1;
      removed += others.length;
    }
    for (const fix of titleFixes()) {
      db.prepare("UPDATE models SET title = ?, updated_at = datetime('now') WHERE id = ?").run(fix.newTitle, fix.id);
      retitled += 1;
    }
  }).immediate();

  // Erst nach dem Commit von der Platte räumen — bei einem Fehler oben bleibt alles stehen.
  for (const file of dropped) {
    await deleteFile(file.filename);
    await deleteMesh(file.id);
    if (file.thumb) orphanThumbs.push(file.thumb);
  }
  for (const thumb of new Set(orphanThumbs)) {
    if (!thumbInUse(thumb)) await deleteThumbnail(thumb);
  }
  return { merged, removed, duplicates: dropped.length, retitled, backup };
}

/**
 * MakerWorld-Kennungen für 3MFs nachtragen, die vor deren Auswertung
 * eingelesen wurden. Läuft einmal im Hintergrund; danach trägt jede Datei
 * den Schlüssel (null, wenn sie keine Kennung hat).
 */
export async function backfillMakerworld(): Promise<{ checked: number; found: number }> {
  const rows = db
    .prepare(
      `SELECT id, filename, model_id FROM files
        WHERE kind = '3mf' AND json_type(meta, '$.makerworld') IS NULL
        ORDER BY id`,
    )
    .all() as { id: number; filename: string; model_id: number }[];

  let found = 0;
  for (const row of rows) {
    // Zwischen den Dateien den Server atmen lassen.
    await new Promise((resolve) => setImmediate(resolve));

    let makerworld: MakerworldMeta | null = null;
    try {
      const zip = new AdmZip(await readFile(join(config.filesDir, row.filename)));
      makerworld = makerworldMeta(rootModelEntry(zip));
    } catch {
      makerworld = null;
    }

    db.prepare("UPDATE files SET meta = json_set(meta, '$.makerworld', json(?)) WHERE id = ?").run(
      JSON.stringify(makerworld),
      row.id,
    );
    if (makerworld) {
      found += 1;
      fillModelFromMakerworld(row.model_id, makerworld);
    }
  }
  return { checked: rows.length, found };
}
