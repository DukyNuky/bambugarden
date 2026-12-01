import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import AdmZip from 'adm-zip';

// config.ts legt Verzeichnisse und Datenbank schon beim Import an.
const dataDir = mkdtempSync(join(tmpdir(), 'bambugarden-test-'));
process.env.DATA_DIR = dataDir;

const { db } = await import('../src/db/index.js');
const { archivePrinted, archiveProfile } = await import('../src/lib/library.js');
const { makerworldMeta, rootModelEntry } = await import('../src/lib/parse.js');
const { backfillMakerworld, cleanupLibrary, titleFixes, variantGroups } = await import('../src/lib/variants.js');

after(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

const MESH =
  '<mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="1" y="0" z="0"/><vertex x="0" y="1" z="0"/></vertices>' +
  '<triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh>';

/** 3MF mit Steckbrief; `tail` legt ihn wie viele Bambu-Dateien hinter die Meshes. */
function threeMf(meta: Record<string, string>, options: { tail?: boolean; salt?: string } = {}): Buffer {
  const tags = Object.entries(meta)
    .map(([key, value]) => `<metadata name="${key}">${value}</metadata>`)
    .join('');
  const body = `<resources><object id="1" type="model">${MESH}</object></resources><build><item objectid="1"/></build>`;
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">' +
    `${options.tail ? body + tags : tags + body}<!-- ${options.salt ?? ''} --></model>`;
  const zip = new AdmZip();
  zip.addFile('3D/3dmodel.model', Buffer.from(xml));
  return zip.toBuffer();
}

type ModelRow = { title: string; designer: string | null; license: string | null; source_url: string | null; notes: string; thumb: string | null };
const modelOf = (id: number) => db.prepare('SELECT * FROM models WHERE id = ?').get(id) as ModelRow;
const filesOf = (id: number) =>
  (db.prepare('SELECT orig_name FROM files WHERE model_id = ? ORDER BY id').all(id) as { orig_name: string }[]).map(
    (row) => row.orig_name,
  );

test('Steckbrief wird gelesen, auch hinter den Meshes und mit XML-Entitäten', () => {
  const file = threeMf(
    {
      DesignModelId: 'US123abc',
      DesignProfileId: '42',
      Title: 'Brücke &amp; Turm',
      Designer: 'Kartoffel',
      License: 'Standard Digital File License',
      ProfileTitle: '0.2mm layer, 2 walls',
    },
    { tail: true },
  );
  assert.deepEqual(makerworldMeta(rootModelEntry(new AdmZip(file))), {
    designModelId: 'US123abc',
    profileId: '42',
    title: 'Brücke & Turm',
    designer: 'Kartoffel',
    license: 'Standard Digital File License',
    profileTitle: '0.2mm layer, 2 walls',
  });
});

test('ohne MakerWorld-Kennung gibt es keinen Steckbrief', () => {
  assert.equal(makerworldMeta(rootModelEntry(new AdmZip(threeMf({ Title: 'Eigenes Projekt' })))), null);
});

test('weiteres Profil desselben Designs landet im vorhandenen Model', async () => {
  const meta = { DesignModelId: 'USvariant1', Title: 'Filament Storage Rack', Designer: 'Anna', License: 'BY' };
  const first = await archiveProfile(
    threeMf({ ...meta, DesignProfileId: '1' }, { salt: 'a' }),
    'Filament+Storage+Rack.3mf',
    '',
    '',
  );
  const second = await archiveProfile(
    threeMf({ ...meta, DesignProfileId: '2' }, { salt: 'b' }),
    'Filament+Storage+Rack(2).3mf',
    '',
    '',
    null,
    'MakerWorld',
    'https://makerworld.com/de/models/1',
  );

  assert.equal(second.id, first.id);
  assert.notEqual(second.fileId, first.fileId);
  assert.deepEqual(filesOf(first.id), ['Filament+Storage+Rack.3mf', 'Filament+Storage+Rack(2).3mf']);
  const model = modelOf(first.id);
  assert.equal(model.title, 'Filament Storage Rack', 'Titel aus der 3MF statt aus dem Dateinamen');
  assert.equal(model.designer, 'Anna');
  assert.equal(model.license, 'BY');
  assert.equal(model.source_url, 'https://makerworld.com/de/models/1', 'Quell-Link des späteren Imports nachgetragen');
});

test('anderes Design wird ein eigenes Model, dieselbe Datei nicht doppelt abgelegt', async () => {
  const fileA = threeMf({ DesignModelId: 'USotherA' }, { salt: 'x' });
  const a = await archiveProfile(fileA, 'a.3mf', '', '');
  const b = await archiveProfile(threeMf({ DesignModelId: 'USotherB' }, { salt: 'x' }), 'b.3mf', '', '');
  assert.notEqual(a.id, b.id);
  assert.deepEqual(await archiveProfile(fileA, 'a-kopie.3mf', '', ''), a);
});

test('Nachdruck eines eigenen Projekts landet im selben Model', async () => {
  // Alle Test-3MFs teilen ein Mesh — sonst landete der Halter bei einer fremden Datei.
  db.prepare("UPDATE files SET meta = json_remove(meta, '$.geometry')").run();
  const first = await archivePrinted(threeMf({ Title: 'Halter' }, { salt: '1' }), 'Halter.3mf', {
    taskName: 'Halter',
    tag: 'P1P',
  });
  const second = await archivePrinted(threeMf({ Title: 'Halter' }, { salt: '2' }), 'Halter.3mf', {
    taskName: 'Halter',
    tag: 'P1P',
  });
  assert.equal(second.id, first.id);
  assert.equal(second.fileId, first.fileId, 'nur neu geslict: die vorhandene Datei bleibt die einzige');
  assert.deepEqual(filesOf(first.id), ['Halter.3mf']);
});

/** Model mit einer Datei, wie es vor der Varianten-Erkennung angelegt wurde. */
function legacyModel(
  title: string,
  design: string,
  name: string,
  extra: { notes?: string; thumb?: string; designTitle?: string | null } = {},
): number {
  const id = Number(
    db.prepare('INSERT INTO models (title, notes, thumb) VALUES (?, ?, ?)').run(title, extra.notes ?? '', extra.thumb ?? null)
      .lastInsertRowid,
  );
  const designTitle = extra.designTitle === undefined ? 'Echter Titel' : extra.designTitle;
  legacyFile(id, name, `hash-${id}`, design, designTitle);
  return id;
}

function legacyFile(modelId: number, name: string, sha256: string, design: string, designTitle: string | null): number {
  const makerworld = designTitle ? { designModelId: design, title: designTitle } : { designModelId: design };
  return Number(
    db
      .prepare("INSERT INTO files (model_id, filename, orig_name, kind, size, sha256, meta) VALUES (?, ?, ?, '3mf', 1, ?, ?)")
      .run(modelId, `legacy-${sha256}-${name}`, name, sha256, JSON.stringify({ plates: [], hasThumbnail: false, makerworld }))
      .lastInsertRowid,
  );
}

test('Aufräumen führt verteilte Varianten zusammen und übernimmt echte Titel', async () => {
  // Die Dateien der Tests oben teilen sich ein Mesh; hier geht es nur um Designs und Bytes.
  db.prepare("UPDATE files SET meta = json_remove(meta, '$.geometry')").run();
  for (const name of ['keep.png', 'other.png']) writeFileSync(join(dataDir, 'thumbs', name), 'png');
  const keep = legacyModel('Clip', 'USmerge', 'Clip.3mf', { thumb: 'keep.png' });
  const other = legacyModel('Clip(1)', 'USmerge', 'Clip(1).3mf', { notes: 'grün drucken', thumb: 'other.png' });
  const third = legacyModel('Mein Clip', 'USmerge', 'Clip(2).3mf');
  const solo = legacyModel('solo teil', 'USsolo', 'solo_teil.3mf');

  const userId = Number(
    db.prepare("INSERT INTO users (username, display_name, password_hash) VALUES ('anna', 'Anna', 'x')").run()
      .lastInsertRowid,
  );
  db.prepare('INSERT INTO favorites (user_id, model_id) VALUES (?, ?)').run(userId, other);
  const tagId = Number(db.prepare("INSERT INTO tags (name) VALUES ('Halter')").run().lastInsertRowid);
  db.prepare('INSERT INTO model_tags (model_id, tag_id) VALUES (?, ?)').run(third, tagId);
  const printId = Number(
    db.prepare("INSERT INTO prints (task_name, model_id, status) VALUES ('Clip', ?, 'finished')").run(other)
      .lastInsertRowid,
  );

  // Dieselbe Datei wie in `keep`, früher über einen zweiten Weg importiert — mit einem Druck darauf,
  // deshalb bleibt beim Aufräumen diese Kopie.
  const keepFile = (db.prepare('SELECT id FROM files WHERE model_id = ?').get(keep) as { id: number }).id;
  const dupeFile = legacyFile(third, 'Clip-kopie.3mf', `hash-${keep}`, 'USmerge', 'Echter Titel');
  const dupeStored = (db.prepare('SELECT filename FROM files WHERE id = ?').get(dupeFile) as { filename: string }).filename;
  writeFileSync(join(dataDir, 'files', dupeStored), 'gleich');
  const dupePrint = Number(
    db.prepare("INSERT INTO prints (task_name, model_id, file_id, status) VALUES ('Clip', ?, ?, 'finished')").run(third, dupeFile)
      .lastInsertRowid,
  );

  // Ohne Titel in der 3MF: Die Kopiernummer des Browsers fliegt raus.
  const numbered = legacyModel('Halter(2)', 'USnotitle', 'Halter(2).3mf', { designTitle: null });
  legacyModel('Halter', 'USnotitle', 'Halter.3mf', { designTitle: null });

  const group = variantGroups().find((g) => g.keep.id === keep);
  assert.ok(group);
  assert.equal(group.keep.id, keep);
  assert.deepEqual(
    group.merge.map((m) => m.id),
    [other, third],
  );
  assert.equal(group.title, 'Echter Titel');
  assert.ok(titleFixes().some((fix) => fix.id === solo && fix.newTitle === 'Echter Titel'));

  assert.equal(variantGroups().find((g) => g.keep.id === numbered)?.title, 'Halter');

  const result = await cleanupLibrary();
  assert.equal(result.merged, 2);
  assert.equal(result.removed, 3);
  assert.equal(result.duplicates, 1);
  assert.ok(existsSync(result.backup), 'Sicherung vorher angelegt');

  assert.deepEqual(filesOf(keep), ['Clip(1).3mf', 'Clip(2).3mf', 'Clip-kopie.3mf'], 'byte-gleiche Datei nur einmal, die gedruckte bleibt');
  assert.equal((db.prepare('SELECT file_id FROM prints WHERE id = ?').get(dupePrint) as { file_id: number }).file_id, dupeFile);
  assert.ok(existsSync(join(dataDir, 'files', dupeStored)), 'die gedruckte Datei bleibt auf der Platte');
  assert.ok(!db.prepare('SELECT 1 FROM files WHERE id = ?').get(keepFile), 'die ungedruckte Kopie ist weg');
  assert.equal(modelOf(numbered).title, 'Halter');
  assert.equal(
    (db.prepare('SELECT COUNT(*) AS n FROM models WHERE id IN (?, ?)').get(other, third) as { n: number }).n,
    0,
  );
  const merged = modelOf(keep);
  assert.equal(merged.title, 'Echter Titel', 'Dateinamen-Titel ersetzt');
  assert.equal(merged.notes, 'grün drucken', 'leere Felder aus den anderen gefüllt');
  assert.equal(merged.thumb, 'keep.png');
  assert.ok(db.prepare('SELECT 1 FROM favorites WHERE user_id = ? AND model_id = ?').get(userId, keep));
  assert.ok(db.prepare('SELECT 1 FROM model_tags WHERE model_id = ? AND tag_id = ?').get(keep, tagId));
  assert.equal((db.prepare('SELECT model_id FROM prints WHERE id = ?').get(printId) as { model_id: number }).model_id, keep);
  assert.ok(!existsSync(join(dataDir, 'thumbs', 'other.png')), 'verwaistes Vorschaubild entfernt');
  assert.ok(existsSync(join(dataDir, 'thumbs', 'keep.png')));
  assert.equal(modelOf(solo).title, 'Echter Titel');

  assert.equal(variantGroups().length, 0, 'danach gibt es nichts mehr zusammenzuführen');
});

test('ältere 3MFs bekommen ihre Kennung einmalig nachgetragen', async () => {
  const modelId = Number(db.prepare("INSERT INTO models (title) VALUES ('Alt')").run().lastInsertRowid);
  writeFileSync(join(dataDir, 'files', 'alt.3mf'), threeMf({ DesignModelId: 'USold', Designer: 'Bert' }, { tail: true }));
  db.prepare(
    "INSERT INTO files (model_id, filename, orig_name, kind, size, sha256, meta) VALUES (?, 'alt.3mf', 'alt.3mf', '3mf', 1, 'hash-alt', '{}')",
  ).run(modelId);

  assert.deepEqual(await backfillMakerworld(), { checked: 1, found: 1 });
  const { meta } = db.prepare("SELECT meta FROM files WHERE filename = 'alt.3mf'").get() as { meta: string };
  assert.equal(JSON.parse(meta).makerworld.designModelId, 'USold');
  assert.equal(modelOf(modelId).designer, 'Bert');
  assert.deepEqual(await backfillMakerworld(), { checked: 0, found: 0 });
});
