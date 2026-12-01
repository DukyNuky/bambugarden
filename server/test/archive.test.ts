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
const { archiveProfile } = await import('../src/lib/library.js');
const { archivePrint, candidatePaths, startCatchUp } = await import('../src/printer/archive.js');
const { SdFileMissing } = await import('../src/printer/ftps.js');
const { printerManager } = await import('../src/printer/manager.js');
const { emptyStatus } = await import('../src/printer/types.js');

after(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

function threeMf(meta: Record<string, string>, salt: string): Buffer {
  const tags = Object.entries(meta)
    .map(([key, value]) => `<metadata name="${key}">${value}</metadata>`)
    .join('');
  const zip = new AdmZip();
  zip.addFile(
    '3D/3dmodel.model',
    Buffer.from(
      `<model unit="millimeter" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">${tags}` +
        `<resources/><build/><!-- ${salt} --></model>`,
    ),
  );
  return zip.toBuffer();
}

/** SD-Karte im Speicher statt FTPS: Fehlende Dateien melden sich wie beim Drucker (FTP 550). */
function fakeCard(files: Record<string, Buffer>) {
  const downloads: string[] = [];
  const sd = {
    download: async (_host: string, _code: string, path: string) => {
      downloads.push(path);
      const buffer = files[path];
      if (!buffer) throw new SdFileMissing(path);
      return buffer;
    },
  };
  return { sd, downloads };
}

function printer(withAccess = true): number {
  return Number(
    db
      .prepare("INSERT INTO printers (name, model, mode, serial, host, access_code) VALUES ('P1P', 'P1P', 'cloud', 'S', ?, ?)")
      .run(withAccess ? '192.168.0.50' : null, withAccess ? '12345678' : null).lastInsertRowid,
  );
}

function print(printerId: number, task: string, startedMinutesAgo = 0): number {
  return Number(
    db
      .prepare(
        "INSERT INTO prints (printer_id, task_name, gcode_file, status, started_at) VALUES (?, ?, ?, 'finished', datetime('now', ?))",
      )
      .run(printerId, task, `${task}.3mf`, `-${startedMinutesAgo} minutes`).lastInsertRowid,
  );
}

/** Den Drucker im Manager als gerade druckend eintragen. */
function setPrinting(printerId: number, printing: boolean): void {
  const connections = (printerManager as unknown as { connections: Map<number, unknown> }).connections;
  if (!printing) {
    connections.delete(printerId);
    return;
  }
  connections.set(printerId, {
    row: { id: printerId, name: 'P1P' },
    client: null,
    status: { ...emptyStatus(), online: true, state: 'RUNNING' },
    lastError: null,
    sequence: 0,
    persistTimer: null,
  });
}

const printRow = (id: number) =>
  db.prepare('SELECT model_id, file_id FROM prints WHERE id = ?').get(id) as { model_id: number | null; file_id: number | null };
const modelTitle = (id: number) => (db.prepare('SELECT title FROM models WHERE id = ?').get(id) as { title: string }).title;

test('gedruckte Platte wird direkt geladen und mit dem Druck verknüpft', async () => {
  const printId = print(printer(), 'X_laptop_stander');
  const { sd, downloads } = fakeCard({ '/cache/X_laptop_stander.3mf': threeMf({}, 'laptop') });

  assert.equal(await archivePrint(printId, { sd }), 'linked');
  const row = printRow(printId);
  assert.ok(row.model_id && row.file_id);
  assert.equal(modelTitle(row.model_id), 'X laptop stander');
  assert.deepEqual(downloads, ['/cache/X_laptop_stander.3mf'], 'keine Auflistung, ein Download');
  assert.equal(await archivePrint(printId, { sd }), 'already-linked');
});

test('liegt die Datei nicht im Cache, wird die Wurzel versucht', async () => {
  const printId = print(printer(), 'Vom Stick');
  const { sd, downloads } = fakeCard({ '/Vom Stick.3mf': threeMf({}, 'stick') });

  assert.equal(await archivePrint(printId, { sd }), 'linked');
  assert.deepEqual(downloads, ['/cache/Vom Stick.3mf', '/Vom Stick.3mf']);
});

test('Platte eines MakerWorld-Designs hängt sich an das vorhandene Model', async () => {
  const fromHelper = await archiveProfile(threeMf({ DesignModelId: 'USdesk', Title: 'Desk Hook' }, 'profil'), 'Desk Hook.3mf', '', '');
  const printId = print(printer(), '0.2mm layer, 2 walls, 15% infill');
  const { sd } = fakeCard({
    '/cache/0.2mm layer, 2 walls, 15% infill.3mf': threeMf({ DesignModelId: 'USdesk', Title: 'Desk Hook' }, 'geslict'),
  });

  assert.equal(await archivePrint(printId, { sd }), 'linked');
  assert.equal(printRow(printId).model_id, fromHelper.id);
  assert.equal(modelTitle(fromHelper.id), 'Desk Hook');
});

test('Kalibrierung, fehlender Zugang und fehlende Datei werden übersprungen', async () => {
  const { sd, downloads } = fakeCard({});
  const withAccess = printer();
  assert.equal(await archivePrint(print(withAccess, 'pa_line_calib_mode'), { sd }), 'calibration');
  assert.equal(await archivePrint(print(withAccess, 'Weg'), { sd }), 'not-on-card');
  assert.equal(await archivePrint(print(printer(false), 'Ohne Zugang'), { sd }), 'no-access');
  assert.deepEqual(downloads, ['/cache/Weg.3mf', '/Weg.3mf'], 'Kalibrierung und fehlender Zugang laden nichts');
});

test('während eines Drucks bleibt die Karte in Ruhe', async () => {
  const printerId = printer();
  const printId = print(printerId, 'Später');
  const { sd, downloads } = fakeCard({ '/cache/Später.3mf': threeMf({}, 'später') });

  setPrinting(printerId, true);
  assert.equal(await archivePrint(printId, { sd }), 'printer-busy');
  assert.throws(() => startCatchUp(printerId, sd), /druckt gerade/);
  setPrinting(printerId, false);

  assert.deepEqual(downloads, []);
  assert.equal(await archivePrint(printId, { sd }), 'linked');
});

test('mögliche Pfade: Cache vor Wurzel, nur der Dateiname zählt', () => {
  assert.deepEqual(candidatePaths('Teil.3mf'), ['/cache/Teil.3mf', '/Teil.3mf']);
  assert.deepEqual(candidatePaths('/sdcard/cache/Teil.3mf'), ['/cache/Teil.3mf', '/Teil.3mf']);
  assert.deepEqual(candidatePaths(''), []);
});

test('ältere Drucke werden im Hintergrund nachgeholt, die neuesten zuerst', async () => {
  const printerId = printer();
  const ids = Array.from({ length: 7 }, (_, i) => print(printerId, `Teil ${i + 1}`, 70 - i * 10));
  const card: Record<string, Buffer> = {};
  for (let i = 1; i <= 6; i++) card[`/cache/Teil ${i}.3mf`] = threeMf({}, `teil-${i}`);
  const { sd, downloads } = fakeCard(card);

  const { status, finished } = startCatchUp(printerId, sd);
  assert.equal(status.running, true);
  assert.equal(status.total, 7);
  assert.equal(startCatchUp(printerId, sd).status, status, 'ein zweiter Start hängt sich an den laufenden');
  await finished;

  assert.deepEqual(
    { ...status },
    { running: false, total: 7, done: 7, linked: 6, skipped: 1, failed: 0, note: null },
  );
  assert.equal(downloads[0], '/cache/Teil 7.3mf', 'der neueste Druck kommt zuerst');
  assert.equal(ids.filter((id) => printRow(id).model_id).length, 6);
});
