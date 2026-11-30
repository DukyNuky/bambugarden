import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

// config.ts legt Verzeichnisse und Datenbank schon beim Import an — deshalb
// erst auf ein Wegwerfverzeichnis zeigen und danach importieren.
const dataDir = mkdtempSync(join(tmpdir(), 'bambugarden-test-'));
process.env.DATA_DIR = dataDir;

const { db } = await import('../src/db/index.js');
const { printerManager } = await import('../src/printer/manager.js');
const { emptyStatus } = await import('../src/printer/types.js');
type PrinterStatus = ReturnType<typeof emptyStatus>;

const warnings: string[] = [];
// Keine Drucker aktiviert: start() setzt hier nur den Logger.
printerManager.start({ warn: (_details, message) => warnings.push(message) });

after(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

type PrintRow = { task_name: string; subtask_id: string | null; status: string; duration_s: number | null };

let nextPrinterId = 1;

/** Ein Drucker ohne MQTT: Meldungen gehen direkt an den (privaten) Report-Handler. */
function printer() {
  const id = nextPrinterId++;
  db.prepare("INSERT INTO printers (id, name, model, mode, serial, enabled) VALUES (?, ?, 'P1P', 'lan', ?, 0)").run(
    id,
    `Testdrucker ${id}`,
    `SERIAL${id}`,
  );

  const manager = printerManager as unknown as { handleReport(conn: unknown, report: object): void };
  let conn = {
    row: { id, name: `Testdrucker ${id}` },
    client: null,
    status: emptyStatus(),
    lastError: null,
    sequence: 0,
    persistTimer: null as NodeJS.Timeout | null,
  };
  const stopTimer = () => {
    if (conn.persistTimer) clearTimeout(conn.persistTimer);
    conn.persistTimer = null;
  };

  return {
    report: (report: object) => manager.handleReport(conn, report),
    status: (): PrinterStatus => conn.status,
    /** Neustart des Servers: Der letzte bekannte Zustand kommt aus der Datenbank. */
    restart: () => {
      stopTimer();
      conn = { ...conn, status: { ...conn.status, online: false }, persistTimer: null };
    },
    prints: () =>
      db
        .prepare('SELECT task_name, subtask_id, status, duration_s FROM prints WHERE printer_id = ? ORDER BY id')
        .all(id) as PrintRow[],
    stop: stopTimer,
  };
}

test('zwei lokale Drucke mit Auftrags-ID "0" landen beide in der Historie', () => {
  const p = printer();
  for (const name of ['teil1', 'teil2']) {
    p.report({ gcode_state: 'PREPARE', subtask_name: name, gcode_file: `${name}.3mf`, subtask_id: '0' });
    p.report({ gcode_state: 'RUNNING' });
    p.report({ gcode_state: 'FINISH' });
  }
  p.stop();

  assert.deepEqual(
    p.prints().map(({ task_name, subtask_id, status }) => ({ task_name, subtask_id, status })),
    [
      { task_name: 'teil1', subtask_id: null, status: 'finished' },
      { task_name: 'teil2', subtask_id: null, status: 'finished' },
    ],
  );
});

test('verpasstes Druckende: der nächste Druck bekommt einen eigenen Eintrag', () => {
  const p = printer();
  p.report({ gcode_state: 'RUNNING', subtask_name: 'langer Druck', subtask_id: '111' });
  // Verbindung weg; der Drucker beendet den Druck und startet den nächsten.
  p.report({ gcode_state: 'RUNNING', subtask_name: 'neuer Druck', subtask_id: '222' });
  p.report({ gcode_state: 'FINISH' });
  p.stop();

  const [first, second, ...rest] = p.prints();
  assert.equal(rest.length, 0);
  assert.deepEqual({ name: first.task_name, status: first.status }, { name: 'langer Druck', status: 'finished' });
  assert.equal(first.duration_s, null, 'Dauer des verpassten Endes ist unbekannt');
  assert.deepEqual({ name: second.task_name, status: second.status }, { name: 'neuer Druck', status: 'finished' });
  assert.equal(typeof second.duration_s, 'number');
});

test('Neustart während eines Drucks führt denselben Eintrag weiter', () => {
  const p = printer();
  p.report({ gcode_state: 'RUNNING', subtask_name: 'Benchy', subtask_id: '333', total_layer_num: 120 });
  p.restart();
  p.report({ gcode_state: 'RUNNING', subtask_name: 'Benchy', subtask_id: '333' });
  p.report({ gcode_state: 'FINISH' });
  p.stop();

  assert.deepEqual(
    p.prints().map(({ task_name, status }) => ({ task_name, status })),
    [{ task_name: 'Benchy', status: 'finished' }],
  );
});

test('lokaler Druck ohne ID bleibt über Statuswechsel derselbe Eintrag', () => {
  const p = printer();
  p.report({ gcode_state: 'RUNNING', subtask_name: 'Halter', subtask_id: '0' });
  p.report({ gcode_state: 'PAUSE' });
  p.report({ gcode_state: 'RUNNING' });
  p.report({ gcode_state: 'FAILED' });
  p.stop();

  assert.deepEqual(
    p.prints().map(({ task_name, status }) => ({ task_name, status })),
    [{ task_name: 'Halter', status: 'failed' }],
  );
});

test('Druckende meldet print-ended — auch nach einem Fehlschlag', () => {
  const ended: string[] = [];
  const listener = (event: { status: string }) => ended.push(event.status);
  printerManager.on('print-ended', listener);

  const p = printer();
  p.report({ gcode_state: 'RUNNING', subtask_name: 'A', subtask_id: '901' });
  p.report({ gcode_state: 'FINISH' });
  p.report({ gcode_state: 'RUNNING', subtask_name: 'B', subtask_id: '902' });
  p.report({ gcode_state: 'FAILED' });
  p.stop();
  printerManager.off('print-ended', listener);

  assert.deepEqual(ended, ['finished', 'failed']);
});

test('ein Fehler in der Druckhistorie lässt Status und Prozess in Ruhe', () => {
  const p = printer();
  p.report({ gcode_state: 'RUNNING', subtask_name: 'Erster', subtask_id: '444' });
  p.report({ gcode_state: 'FINISH' });
  warnings.length = 0;

  // Dieselbe Auftrags-ID noch einmal verletzt den Unique-Index beim Eintragen.
  assert.doesNotThrow(() => p.report({ gcode_state: 'RUNNING', subtask_name: 'Zweiter', subtask_id: '444' }));
  p.stop();

  assert.equal(p.status().state, 'RUNNING', 'der Live-Status wird trotzdem aktualisiert');
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /Druckhistorie/);
});
