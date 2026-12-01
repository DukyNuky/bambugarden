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
import { geometryFingerprint } from './mesh.js';
import { makerworldMeta, rootModelEntry, type MakerworldMeta } from './parse.js';
import { deleteFile, deleteMesh, deleteThumbnail } from './storage.js';

export type VariantModel = { id: number; title: string; files: number; prints: number };

export type VariantGroup = {
  /** Schlüssel der Gruppe (Model-ID des bleibenden Models). */
  designModelId: string;
  /** Warum die Models zusammengehören. */
  reason: 'design' | 'geometry' | 'both';
  /** Titel, den das zusammengeführte Model trägt. */
  title: string;
  keep: VariantModel;
  merge: VariantModel[];
};

export type TitleFix = { id: number; title: string; newTitle: string };

export type CleanupResult = {
  merged: number;
  removed: number;
  /** Byte- oder geometriegleiche Dateien, die nach dem Zusammenführen doppelt im Model lagen. */
  duplicates: number;
  retitled: number;
  backup: string;
};

const DESIGN = "json_extract(f.meta, '$.makerworld.designModelId')";
const DESIGN_TITLE = "json_extract(f.meta, '$.makerworld.title')";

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

type FileKey = { model_id: number; sha256: string; design: string | null; geometry: string | null };

/**
 * Models, die zusammengehören: gleiches MakerWorld-Design, gleiche Datei oder
 * gleiche Geometrie (dieselbe Platte, nur neu geslict). Verbindet transitiv —
 * A und B teilen das Design, B und C die Geometrie → eine Gruppe.
 */
function duplicateComponents(): { ids: number[]; reasons: Set<'design' | 'geometry'>; designs: string[] }[] {
  const files = db
    .prepare(
      `SELECT f.model_id, f.sha256, ${DESIGN} AS design, json_extract(f.meta, '$.geometry') AS geometry
         FROM files f ORDER BY f.id`,
    )
    .all() as FileKey[];

  const parent = new Map<number, number>();
  const find = (id: number): number => {
    let root = id;
    while (parent.get(root) !== undefined && parent.get(root) !== root) root = parent.get(root)!;
    parent.set(id, root);
    return root;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(Math.max(ra, rb), Math.min(ra, rb));
  };

  const firstOf = new Map<string, number>();
  const edges: { a: number; b: number; reason: 'design' | 'geometry' }[] = [];
  for (const file of files) {
    find(file.model_id);
    const keys: [string, 'design' | 'geometry'][] = [[`s:${file.sha256}`, 'geometry']];
    if (file.design) keys.push([`d:${file.design}`, 'design']);
    if (file.geometry) keys.push([`g:${file.geometry}`, 'geometry']);
    for (const [key, reason] of keys) {
      const first = firstOf.get(key);
      if (first === undefined) firstOf.set(key, file.model_id);
      else if (first !== file.model_id) {
        union(first, file.model_id);
        edges.push({ a: first, b: file.model_id, reason });
      }
    }
  }

  const groups = new Map<number, { ids: Set<number>; reasons: Set<'design' | 'geometry'>; designs: Set<string> }>();
  for (const edge of edges) {
    const root = find(edge.a);
    const group = groups.get(root) ?? { ids: new Set<number>(), reasons: new Set(), designs: new Set<string>() };
    group.ids.add(edge.a).add(edge.b);
    group.reasons.add(edge.reason);
    groups.set(root, group);
  }
  for (const file of files) {
    const group = groups.get(find(file.model_id));
    if (group && file.design) group.designs.add(file.design);
  }
  return [...groups.values()]
    .map((group) => ({ ids: [...group.ids].sort((x, y) => x - y), reasons: group.reasons, designs: [...group.designs] }))
    .sort((x, y) => x.ids[0] - y.ids[0]);
}

function modelSummaries(ids: number[]): VariantModel[] {
  return db
    .prepare(
      `SELECT m.id, m.title,
              (SELECT COUNT(*) FROM files x WHERE x.model_id = m.id) AS files,
              (SELECT COUNT(*) FROM prints p WHERE p.model_id = m.id) AS prints
         FROM models m WHERE m.id IN (${ids.map(() => '?').join(',')}) ORDER BY m.id`,
    )
    .all(...ids) as VariantModel[];
}

function bestDesignTitle(designs: string[]): string | null {
  for (const design of designs) {
    const title = designTitle(design);
    if (title) return title;
  }
  return null;
}

/** Models, die zusammengehören. Das älteste Model bleibt. */
export function variantGroups(): VariantGroup[] {
  return duplicateComponents().map((component) => {
    const [keep, ...merge] = modelSummaries(component.ids);
    const names = fileNamesOf(component.ids);
    const reason = component.reasons.size > 1 ? 'both' : [...component.reasons][0];
    return {
      designModelId: String(keep.id),
      reason,
      title: mergedTitle(keep.title, names, bestDesignTitle(component.designs)),
      keep,
      merge,
    };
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
 * Jede Platte nur einmal behalten: byte-gleiche Dateien (dieselbe Datei auf
 * zwei Wegen importiert) und geometriegleiche (nur neu geslict). Es bleibt die
 * Datei, die am häufigsten gedruckt wurde, bei Gleichstand die älteste. Drucke
 * zeigen danach auf sie. Gibt die entfernten Zeilen zurück.
 */
function dropDuplicateFiles(modelId: number): DroppedFile[] {
  const files = db
    .prepare(
      `SELECT f.id, f.filename, f.thumb, f.sha256, json_extract(f.meta, '$.geometry') AS geometry,
              (SELECT COUNT(*) FROM prints p WHERE p.file_id = f.id) AS prints
         FROM files f WHERE f.model_id = ? ORDER BY prints DESC, f.id`,
    )
    .all(modelId) as (DroppedFile & { sha256: string; geometry: string | null; prints: number })[];

  const keeperOf = new Map<string, number>();
  const dropped: DroppedFile[] = [];
  for (const file of files) {
    const keys = [`s:${file.sha256}`, ...(file.geometry ? [`g:${file.geometry}`] : [])];
    const keeper = keys.map((key) => keeperOf.get(key)).find((id) => id !== undefined);
    if (keeper === undefined) {
      for (const key of keys) keeperOf.set(key, file.id);
      continue;
    }
    for (const key of keys) if (!keeperOf.has(key)) keeperOf.set(key, keeper);
    db.prepare('UPDATE prints SET file_id = ? WHERE file_id = ?').run(keeper, file.id);
    db.prepare('UPDATE models SET thumb = (SELECT thumb FROM files WHERE id = ?) WHERE id = ? AND thumb = ?').run(
      keeper,
      modelId,
      file.thumb,
    );
    db.prepare('DELETE FROM files WHERE id = ?').run(file.id);
    dropped.push({ id: file.id, filename: file.filename, thumb: file.thumb });
  }
  return dropped;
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
    for (const component of duplicateComponents()) {
      const [keep, ...others] = component.ids;
      orphanThumbs.push(...mergeInto(keep, others, bestDesignTitle(component.designs)));
      merged += 1;
      removed += others.length;
    }
    // Auch in Models ohne Partner kann dieselbe Platte mehrfach liegen.
    for (const { id } of db.prepare('SELECT id FROM models').all() as { id: number }[]) {
      dropped.push(...dropDuplicateFiles(id));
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

/**
 * Wie viele Dateien „Bibliothek aufräumen“ entfernen würde: pro künftigem
 * Model jede Platte (gleiche Datei oder gleiche Geometrie) nur einmal.
 */
export function pendingDuplicateFiles(): number {
  const rootOf = new Map<number, number>();
  for (const component of duplicateComponents()) {
    for (const id of component.ids) rootOf.set(id, component.ids[0]);
  }
  const files = db
    .prepare(`SELECT f.model_id, f.sha256, json_extract(f.meta, '$.geometry') AS geometry FROM files f ORDER BY f.id`)
    .all() as { model_id: number; sha256: string; geometry: string | null }[];

  const seen = new Set<string>();
  let duplicates = 0;
  for (const file of files) {
    const root = rootOf.get(file.model_id) ?? file.model_id;
    const keys = [`${root}|s:${file.sha256}`, ...(file.geometry ? [`${root}|g:${file.geometry}`] : [])];
    if (keys.some((key) => seen.has(key))) duplicates += 1;
    for (const key of keys) seen.add(key);
  }
  return duplicates;
}

/**
 * Geometrie-Fingerabdruck für STL- und 3MF-Dateien nachtragen, die vor dessen
 * Einführung eingelesen wurden. Läuft einmal im Hintergrund.
 */
export async function backfillGeometry(): Promise<{ checked: number; found: number }> {
  const rows = db
    .prepare(
      `SELECT id, kind, filename FROM files
        WHERE kind IN ('3mf', 'stl') AND json_type(meta, '$.geometry') IS NULL
        ORDER BY id`,
    )
    .all() as { id: number; kind: string; filename: string }[];

  let found = 0;
  for (const row of rows) {
    await new Promise((resolve) => setImmediate(resolve));
    let geometry: string | null = null;
    try {
      geometry = geometryFingerprint(row.kind, await readFile(join(config.filesDir, row.filename)));
    } catch {
      geometry = null;
    }
    db.prepare("UPDATE files SET meta = json_set(meta, '$.geometry', ?) WHERE id = ?").run(geometry, row.id);
    if (geometry) found += 1;
  }
  return { checked: rows.length, found };
}
