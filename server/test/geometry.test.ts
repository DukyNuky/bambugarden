import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import AdmZip from 'adm-zip';

// config.ts legt Verzeichnisse und Datenbank schon beim Import an.
const dataDir = mkdtempSync(join(tmpdir(), 'bambugarden-test-'));
process.env.DATA_DIR = dataDir;

const { db } = await import('../src/db/index.js');
const { archivePrinted, archiveProfile } = await import('../src/lib/library.js');
const { geometryFingerprint } = await import('../src/lib/mesh.js');
const { cleanupLibrary, pendingDuplicateFiles, variantGroups } = await import('../src/lib/variants.js');

after(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

/** Ein Quader als Mesh. */
function box(w: number, d: number, h: number): string {
  const v = [
    [0, 0, 0], [w, 0, 0], [w, d, 0], [0, d, 0],
    [0, 0, h], [w, 0, h], [w, d, h], [0, d, h],
  ];
  const t = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  return (
    '<mesh><vertices>' + v.map(([x, y, z]) => `<vertex x="${x}" y="${y}" z="${z}"/>`).join('') +
    '</vertices><triangles>' + t.map(([a, b, c]) => `<triangle v1="${a}" v2="${b}" v3="${c}"/>`).join('') +
    '</triangles></mesh>'
  );
}

type Item = { mesh: string; transform?: string };

/** Platte mit Objekten; `slicer` steht für alles, was beim Neu-Slicen anders wird. */
function plate(items: Item[], slicer = '', meta: Record<string, string> = {}): Buffer {
  const objects = items.map((item, i) => `<object id="${i + 1}" type="model">${item.mesh}</object>`).join('');
  const build = items
    .map((item, i) => `<item objectid="${i + 1}"${item.transform ? ` transform="${item.transform}"` : ''}/>`)
    .join('');
  const tags = Object.entries(meta).map(([k, v]) => `<metadata name="${k}">${v}</metadata>`).join('');
  const zip = new AdmZip();
  zip.addFile(
    '3D/3dmodel.model',
    Buffer.from(
      `<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">${tags}` +
        `<resources>${objects}</resources><build>${build}</build></model>`,
    ),
  );
  zip.addFile('Metadata/plate_1.gcode', Buffer.from(`; geslict mit ${slicer}\nG1 X0`));
  return zip.toBuffer();
}

const at = (x: number, y: number) => `1 0 0 0 1 0 0 0 1 ${x} ${y} 0`;
const fp = (buffer: Buffer) => geometryFingerprint('3mf', buffer);
const filesOf = (modelId: number) =>
  (db.prepare('SELECT id FROM files WHERE model_id = ? ORDER BY id').all(modelId) as { id: number }[]).map((r) => r.id);

test('Fingerabdruck: neu geslict oder verschoben bleibt gleich, Größe und Inhalt zählen', () => {
  const cube = box(10, 10, 10);
  const original = fp(plate([{ mesh: cube, transform: at(100, 100) }], '0.20mm PLA'));
  assert.ok(original);
  assert.equal(fp(plate([{ mesh: cube, transform: at(40, 160) }], '0.16mm PETG')), original, 'anders geslict und verschoben');
  assert.notEqual(fp(plate([{ mesh: cube, transform: '0.5 0 0 0 0.5 0 0 0 0.5 100 100 0' }])), original, 'kleiner skaliert');
  assert.notEqual(fp(plate([{ mesh: box(10, 10, 12), transform: at(100, 100) }])), original, 'andere Form');
  assert.notEqual(
    fp(plate([{ mesh: cube, transform: at(100, 100) }, { mesh: cube, transform: at(130, 100) }])),
    original,
    'ein Würfel mehr ist eine andere Platte',
  );
  assert.equal(
    fp(plate([{ mesh: cube, transform: at(10, 10) }, { mesh: box(5, 5, 5), transform: at(50, 50) }])),
    fp(plate([{ mesh: box(5, 5, 5), transform: at(80, 20) }, { mesh: cube, transform: at(20, 80) }])),
    'Reihenfolge und Lage der Objekte egal',
  );
  assert.equal(geometryFingerprint('3mf', Buffer.from('kaputt')), null);
});

/** Druckdatei wie vom Drucker: kein Mesh, nur G-Code und die Objektliste der Platte. */
function printFile(objects: { name: string; x: number; y: number; w: number; d: number; area: number }[], layer = 0.2): Buffer {
  const zip = new AdmZip();
  zip.addFile('3D/3dmodel.model', Buffer.from('<model unit="millimeter"><resources></resources><build/></model>'));
  zip.addFile(
    'Metadata/plate_1.json',
    Buffer.from(
      JSON.stringify({
        bbox_objects: objects.map((o, id) => ({
          id,
          name: o.name,
          area: o.area,
          layer_height: layer,
          bbox: [o.x, o.y, o.x + o.w, o.y + o.d],
        })),
      }),
    ),
  );
  zip.addFile('Metadata/plate_1.gcode', Buffer.from(`; Schicht ${layer}`));
  return zip.toBuffer();
}

test('Druckdateien ohne Mesh: gleiche Objekte gleich groß, Lage und Schichthöhe egal', () => {
  const deckel = { name: 'Deckel.stl', w: 67, d: 58, area: 2188.4 };
  const unterteil = { name: 'Unterteil.stl', w: 42.7, d: 43.2, area: 429.9 };
  const first = fp(printFile([{ ...deckel, x: 41.9, y: 76.4 }, { ...unterteil, x: 162.2, y: 174.6 }], 0.2));
  assert.ok(first);
  assert.equal(fp(printFile([{ ...unterteil, x: 10, y: 10 }, { ...deckel, x: 100, y: 100 }], 0.16)), first);
  assert.notEqual(fp(printFile([{ ...deckel, x: 41.9, y: 76.4 }])), first, 'ein Teil weniger');
  assert.notEqual(fp(printFile([{ ...deckel, w: 70, x: 41.9, y: 76.4 }, { ...unterteil, x: 162.2, y: 174.6 }])), first, 'größer');
});

test('nur neu geslicte Platte wird nicht noch einmal abgelegt', async () => {
  const halter = box(20, 8, 30);
  const first = await archivePrinted(plate([{ mesh: halter, transform: at(90, 90) }], 'A'), 'Halter.gcode.3mf', {
    taskName: 'Halter',
    tag: 'P1P',
  });
  // Anderer Name, andere Einstellungen, dieselbe Platte.
  const again = await archivePrinted(plate([{ mesh: halter, transform: at(60, 120) }], 'B'), 'Halter neu.gcode.3mf', {
    taskName: 'Halter neu',
    tag: 'P1P',
  });
  assert.equal(again.id, first.id);
  assert.equal(again.fileId, first.fileId);
  assert.deepEqual(filesOf(first.id), [first.fileId]);

  const changed = await archivePrinted(plate([{ mesh: box(20, 8, 35), transform: at(90, 90) }], 'C'), 'Halter.gcode.3mf', {
    taskName: 'Halter',
    tag: 'P1P',
  });
  assert.equal(changed.id, first.id, 'gleicher Name, geänderte Form: weitere Datei im selben Model');
  assert.notEqual(changed.fileId, first.fileId);
});

test('Druckprofile mit gleicher Geometrie bleiben beim Import erhalten', async () => {
  const vase = box(30, 30, 80);
  const a = await archiveProfile(plate([{ mesh: vase }], '0.4', { DesignModelId: 'USvase' }), 'Vase 0.4.3mf', '', '');
  const b = await archiveProfile(plate([{ mesh: vase }], '0.6', { DesignModelId: 'USvase' }), 'Vase 0.6.3mf', '', '');
  assert.equal(a.id, b.id);
  assert.notEqual(a.fileId, b.fileId, 'bewusst geladene Profile werden nicht stillschweigend verworfen');
});

test('Aufräumen: gleiche Platte in zwei Models wird eins, die gedruckte Datei bleibt', async () => {
  db.exec('DELETE FROM prints; DELETE FROM files; DELETE FROM models;');
  const clip = box(12, 4, 3);
  const older = await archiveProfile(plate([{ mesh: clip }], 'x'), 'Clip.3mf', 'Clip', '');
  const newer = await archiveProfile(plate([{ mesh: clip, transform: at(30, 30) }], 'y'), 'Clip neu.3mf', 'Clip neu', '');
  assert.notEqual(older.id, newer.id);
  const printId = Number(
    db
      .prepare("INSERT INTO prints (task_name, model_id, file_id, status) VALUES ('Clip neu', ?, ?, 'finished')")
      .run(newer.id, newer.fileId).lastInsertRowid,
  );

  const [group] = variantGroups();
  assert.equal(group.reason, 'geometry');
  assert.equal(group.keep.id, older.id);
  assert.equal(pendingDuplicateFiles(), 1);

  const result = await cleanupLibrary();
  assert.equal(result.merged, 1);
  assert.equal(result.duplicates, 1);
  assert.deepEqual(filesOf(older.id), [newer.fileId], 'die gedruckte Datei bleibt');
  const print = db.prepare('SELECT model_id, file_id FROM prints WHERE id = ?').get(printId) as { model_id: number; file_id: number };
  assert.deepEqual(print, { model_id: older.id, file_id: newer.fileId });
  assert.equal(variantGroups().length, 0);
  assert.equal(pendingDuplicateFiles(), 0);
});
