/**
 * Filamentverbrauch aus der Bambu-Cloud nachtragen.
 *
 * Über MQTT meldet der Drucker kein Gewicht — es steht nur in den Slicer-Daten.
 * Für Drucke aus der Bibliothek holen wir es aus der 3MF, für alles andere
 * (etwa direkt aus Bambu Studio gestartet) gab es bisher gar nichts. Die Cloud
 * kennt zu jedem Auftrag das berechnete Gewicht; hier wird es den passenden
 * Zeilen in `prints` zugeordnet.
 */

import { db } from '../db/index.js';
import { cloudTasks, type CloudTask } from './cloud.js';
import { printerManager, type PrinterRow } from './manager.js';

/** Wie weit zurück fehlende Gewichte nachgetragen werden. */
const MAX_AGE_DAYS = 90;
const SYNC_INTERVAL_MS = 30 * 60_000;
/** Die Cloud braucht nach Druckende einen Moment, bis der Auftrag dort steht. */
const AFTER_PRINT_DELAY_MS = 3 * 60_000;
/** Weiter auseinander können Start beim Drucker und Start in der Cloud nicht liegen. */
const MAX_START_GAP_MS = 2 * 60 * 60_000;

export type PrintRow = {
  id: number;
  task_name: string;
  subtask_id: string | null;
  started_at: string;
};

export type SyncResult = { checked: number; updated: number; grams: number };

type Logger = { info: (message: string) => void; warn: (message: string) => void };

/** "Kabelhalter.gcode.3mf" und "Kabelhalter" sollen als gleich gelten. */
function normalizeName(value: string): string {
  return value
    .split('/')
    .pop()!
    .replace(/\.gcode\.3mf$/i, '')
    .replace(/\.(3mf|gcode|stl)$/i, '')
    .trim()
    .toLowerCase();
}

/** SQLite speichert UTC ohne Zeitzonenkennung. */
function sqlEpoch(value: string): number {
  return Date.parse(value.includes('T') ? value : `${value.replace(' ', 'T')}Z`);
}

/**
 * Den passenden Cloud-Auftrag zu einem Druck finden.
 *
 * Die Auftrags-ID des Druckers stimmt nicht bei jeder Firmware mit der
 * Cloud-ID überein, und die Namen weichen regelmäßig ab: über MQTT kommt der
 * Plattenname, in der Cloud steht der Projektname. Verlässlich ist vor allem
 * die Startzeit — auf einem Drucker läuft immer nur ein Auftrag, wer zeitgleich
 * gestartet ist, ist derselbe. Unter 40 Punkten wird nichts zugeordnet.
 */
export function bestMatch(print: PrintRow, tasks: CloudTask[], used = new Set<string>()): CloudTask | null {
  const startedAt = sqlEpoch(print.started_at);
  const name = normalizeName(print.task_name ?? '');

  let best: { task: CloudTask; score: number } | null = null;

  for (const task of tasks) {
    if (used.has(task.id) || task.grams === null) continue;

    let score = 0;
    if (print.subtask_id && print.subtask_id === task.id) score += 100;

    const taskName = normalizeName(task.title ?? '');
    if (name && taskName) {
      if (name === taskName) score += 40;
      else if (name.includes(taskName) || taskName.includes(name)) score += 20;
    }

    if (Number.isFinite(startedAt) && task.startTime !== null) {
      const gap = Math.abs(task.startTime - startedAt);
      // Zu weit auseinander: das kann nicht derselbe Auftrag sein.
      if (gap > MAX_START_GAP_MS) continue;
      // Bis eine Dreiviertelstunde Versatz reicht die Zeit allein — so lange
      // können Dateiübertragung und Vorheizen dauern, bevor RUNNING gemeldet wird.
      score += gap < 10 * 60_000 ? 45 : gap < 45 * 60_000 ? 40 : 15;
    }

    if (score >= 40 && (!best || score > best.score)) best = { task, score };
  }

  return best?.task ?? null;
}

/**
 * Gewichte für einen Drucker nachtragen. Nur abgeschlossene Drucke: bei einem
 * Abbruch ging weniger Filament durch als der Slicer gerechnet hat, das wäre
 * geschönt.
 */
export async function syncPrinterTasks(printerId: number): Promise<SyncResult> {
  const row = db.prepare('SELECT * FROM printers WHERE id = ?').get(printerId) as PrinterRow | undefined;
  if (!row) throw new Error('Drucker nicht gefunden');
  if (row.mode !== 'cloud') {
    throw new Error('Nur im Cloud-Modus möglich — die Auftragsdaten liegen in der Bambu-Cloud');
  }
  if (!row.cloud_token) throw new Error('Kein Cloud-Token hinterlegt — bitte neu anmelden');

  const open = db
    .prepare(
      `SELECT id, task_name, subtask_id, started_at
         FROM prints
        WHERE printer_id = ? AND status = 'finished' AND weight_g IS NULL
          AND started_at >= datetime('now', ?)
        ORDER BY started_at DESC`,
    )
    .all(printerId, `-${MAX_AGE_DAYS} days`) as PrintRow[];

  if (open.length === 0) return { checked: 0, updated: 0, grams: 0 };

  const tasks = await cloudTasks(row.cloud_region, row.cloud_token, {
    deviceId: row.serial,
    limit: 100,
  });
  // Falls die API den deviceId-Filter ignoriert, hier noch einmal aussortieren.
  const mine = tasks.filter((task) => !task.deviceId || !row.serial || task.deviceId === row.serial);

  const update = db.prepare(
    'UPDATE prints SET weight_g = ?, duration_s = COALESCE(duration_s, ?) WHERE id = ?',
  );

  const used = new Set<string>();
  let updated = 0;
  let grams = 0;

  for (const print of open) {
    const task = bestMatch(print, mine, used);
    if (!task || task.grams === null) continue;

    used.add(task.id);
    update.run(task.grams, task.seconds, print.id);
    updated += 1;
    grams += task.grams;
  }

  return { checked: open.length, updated, grams: Math.round(grams) };
}

// ---------- Zeitsteuerung ----------

let interval: NodeJS.Timeout | null = null;
const pending = new Map<number, NodeJS.Timeout>();

async function syncAll(log: Logger): Promise<void> {
  const rows = db
    .prepare("SELECT id, name FROM printers WHERE mode = 'cloud' AND cloud_token IS NOT NULL")
    .all() as { id: number; name: string }[];

  for (const row of rows) {
    try {
      const result = await syncPrinterTasks(row.id);
      if (result.updated > 0) {
        log.info(`${row.name}: ${result.updated} Drucke mit ${result.grams} g Filament ergänzt.`);
      }
    } catch (error) {
      // Abgelaufene Tokens oder eine zickige Cloud dürfen den Betrieb nicht stören.
      log.warn(`Filament-Abgleich für ${row.name} fehlgeschlagen: ${(error as Error).message}`);
    }
  }
}

function scheduleFor(printerId: number, delay: number, log: Logger): void {
  clearTimeout(pending.get(printerId));
  const timer = setTimeout(() => {
    pending.delete(printerId);
    syncPrinterTasks(printerId)
      .then((result) => {
        if (result.updated > 0) log.info(`Filament nachgetragen: ${result.grams} g.`);
      })
      .catch((error: Error) => log.warn(`Filament-Abgleich fehlgeschlagen: ${error.message}`));
  }, delay);
  timer.unref();
  pending.set(printerId, timer);
}

export function startTaskSync(log: Logger): void {
  printerManager.on('print-finished', ({ printerId }: { printerId: number }) => {
    const row = db.prepare('SELECT mode FROM printers WHERE id = ?').get(printerId) as
      | { mode: string }
      | undefined;
    if (row?.mode === 'cloud') scheduleFor(printerId, AFTER_PRINT_DELAY_MS, log);
  });

  interval = setInterval(() => void syncAll(log), SYNC_INTERVAL_MS);
  interval.unref();

  // Einmal kurz nach dem Start aufräumen, aber nicht im Bootpfad.
  const initial = setTimeout(() => void syncAll(log), 60_000);
  initial.unref();
}

export function stopTaskSync(): void {
  if (interval) clearInterval(interval);
  interval = null;
  for (const timer of pending.values()) clearTimeout(timer);
  pending.clear();
}
