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
const { archiveMissing, archivePrint, findOnCard } = await import('../src/printer/archive.js');
type SdFile = Parameters<typeof findOnCard>[0][number];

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

/** SD-Karte im Speicher statt FTPS. */
function fakeCard(files: Record<string, Buffer>) {
  const listing: SdFile[] = Object.entries(files).map(([path, buffer]) => ({
    path,
    name: path.split('/').pop()!,
    dir: path.slice(0, path.lastIndexOf('/')) || '/',
    size: buffer.length,
    date: 'Nov 30 12:00',
    kind: '3mf',
  }));
  const calls = { list: 0, download: [] as string[] };
  const sd = {
    list: async () => {
      calls.list += 1;
      return listing;
    },
    download: async (_host: string, _code: string, path: string) => {
      calls.download.push(path);
      const buffer = files[path];
      if (!buffer) throw new Error('nicht auf der Karte');
      return buffer;
    },
  };
  return { sd, calls };
}

function printer(withAccess = true): number {
  return Number(
    db
      .prepare("INSERT INTO printers (name, model, mode, serial, host, access_code) VALUES ('P1P', 'P1P', 'cloud', 'S', ?, ?)")
      .run(withAccess ? '192.168.0.50' : null, withAccess ? '12345678' : null).lastInsertRowid,
  );
}

function print(printerId: number, task: string, gcodeFile: string | null = `${task}.3mf`): number {
  return Number(
    db
      .prepare("INSERT INTO prints (printer_id, task_name, gcode_file, status) VALUES (?, ?, ?, 'finished')")
      .run(printerId, task, gcodeFile).lastInsertRowid,
  );
}

const printRow = (id: number) =>
  db.prepare('SELECT model_id, file_id FROM prints WHERE id = ?').get(id) as { model_id: number | null; file_id: number | null };
const modelTitle = (id: number) => (db.prepare('SELECT title FROM models WHERE id = ?').get(id) as { title: string }).title;

test('gedruckte Platte wird von der Karte gesichert und mit dem Druck verknüpft', async () => {
  const printerId = printer();
  const printId = print(printerId, 'X_laptop_stander');
  const { sd, calls } = fakeCard({ '/cache/X_laptop_stander.3mf': threeMf({}, 'laptop') });

  assert.equal(await archivePrint(printId, { sd }), 'linked');
  const row = printRow(printId);
  assert.ok(row.model_id && row.file_id);
  assert.equal(modelTitle(row.model_id), 'X laptop stander');
  assert.deepEqual(calls.download, ['/cache/X_laptop_stander.3mf']);
  assert.equal(await archivePrint(printId, { sd }), 'already-linked');
});

test('Platte eines MakerWorld-Designs hängt sich an das vorhandene Model', async () => {
  const fromHelper = await archiveProfile(threeMf({ DesignModelId: 'USdesk', Title: 'Desk Hook' }, 'profil'), 'Desk Hook.3mf', '', '');
  const printerId = printer();
  const printId = print(printerId, '0.2mm layer, 2 walls, 15% infill');
  const { sd } = fakeCard({
    '/cache/0.2mm layer, 2 walls, 15% infill.3mf': threeMf({ DesignModelId: 'USdesk', Title: 'Desk Hook' }, 'geslict'),
  });

  assert.equal(await archivePrint(printId, { sd }), 'linked');
  assert.equal(printRow(printId).model_id, fromHelper.id);
  assert.equal(modelTitle(fromHelper.id), 'Desk Hook');
});

test('Kalibrierung, fehlender Zugang und fehlende Datei werden übersprungen', async () => {
  const { sd } = fakeCard({});
  const withAccess = printer();
  assert.equal(await archivePrint(print(withAccess, 'pa_line_calib_mode'), { sd }), 'calibration');
  assert.equal(await archivePrint(print(withAccess, 'Weg'), { sd }), 'not-on-card');
  assert.equal(await archivePrint(print(printer(false), 'Ohne Zugang'), { sd }), 'no-access');
});

test('liegt die Datei doppelt auf der Karte, gewinnt der Cache', () => {
  const files = ['/Teil.3mf', '/cache/Teil.3mf'].map(
    (path): SdFile => ({ path, name: 'Teil.3mf', dir: path.startsWith('/cache') ? '/cache' : '/', size: 1, date: '', kind: '3mf' }),
  );
  assert.equal(findOnCard(files, 'teil.3mf')?.path, '/cache/Teil.3mf');
  assert.equal(findOnCard(files, '/sdcard/Teil.3mf')?.path, '/cache/Teil.3mf');
});

test('ältere Drucke werden portionsweise nachgeholt', async () => {
  const printerId = printer();
  const ids = Array.from({ length: 7 }, (_, i) => print(printerId, `Teil ${i + 1}`));
  const card: Record<string, Buffer> = {};
  for (let i = 1; i <= 6; i++) card[`/cache/Teil ${i}.3mf`] = threeMf({}, `teil-${i}`);
  const { sd, calls } = fakeCard(card);

  const first = await archiveMissing(printerId, 0, 5, sd);
  assert.deepEqual(first, { linked: 5, skipped: 0, failed: 0, lastId: ids[4], more: true });
  const second = await archiveMissing(printerId, first.lastId, 5, sd);
  assert.deepEqual(second, { linked: 1, skipped: 1, failed: 0, lastId: ids[6], more: false });
  assert.equal(calls.list, 2, 'eine Auflistung der Karte pro Portion');
  assert.equal(ids.filter((id) => printRow(id).model_id).length, 6);
});
