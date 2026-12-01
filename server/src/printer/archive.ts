/**
 * Gedruckte Dateien automatisch archivieren.
 *
 * Nach jedem Druck liegt die Platte (eine geslicte 3MF) auf der SD-Karte des
 * Druckers — Cloud-Aufträge im Ordner /cache. Ist für den Drucker die lokale
 * IP samt Access-Code hinterlegt, holt BambuGarden sie per FTPS ab, legt sie
 * in die Bibliothek und verknüpft den Druck damit. Damit landen auch Drucke
 * eigener Projekte in der Bibliothek, und „Nochmal“ öffnet genau diese Platte.
 *
 * Den Dateinamen kennt der Drucker selbst (gcode_file); deshalb wird direkt
 * geladen, statt erst die Karte aufzulisten — das dauert bei einem vollen
 * Cache über eine halbe Minute.
 */

import { config } from '../config.js';
import { db } from '../db/index.js';
import { archivePrinted } from '../lib/library.js';
import { downloadPrinterSdFile, SdFileMissing } from './ftps.js';
import { printerManager, type PrinterRow } from './manager.js';

type Logger = { info: (message: string) => void; warn: (message: string) => void };

type Sd = { download: typeof downloadPrinterSdFile };
const realSd: Sd = { download: downloadPrinterSdFile };

type PrintRow = {
  id: number;
  printer_id: number | null;
  task_name: string;
  gcode_file: string | null;
  model_id: number | null;
};

export type ArchiveOutcome =
  | 'linked'
  | 'already-linked'
  | 'calibration'
  | 'no-access'
  | 'not-on-card'
  | 'printer-busy';

/** Kalibrierdrucke legt Bambu Studio selbst an; sie gehören nicht in die Bibliothek. */
const CALIBRATION = /_calib_mode$/i;

const BUSY_STATES = new Set(['RUNNING', 'PREPARE', 'PAUSE', 'SLICING']);

/** Wartezeiten bis zum ersten Versuch und den Wiederholungen nach Fehlern. */
const ATTEMPT_DELAYS_MS = [60_000, 5 * 60_000, 15 * 60_000];
/** Druckt der Drucker gerade, wird so lange gewartet — höchstens bis zur Frist. */
const BUSY_RETRY_MS = 10 * 60_000;
const BUSY_GIVE_UP_MS = 72 * 3_600_000;

function sdAccess(printerId: number | null): { printer: PrinterRow; host: string; code: string } | null {
  if (!printerId) return null;
  const printer = db.prepare('SELECT * FROM printers WHERE id = ?').get(printerId) as PrinterRow | undefined;
  const host = printer?.host?.trim();
  const code = printer?.access_code?.trim();
  return printer && host && code ? { printer, host, code } : null;
}

/**
 * Während eines Drucks bleibt die Karte in Ruhe: Der FTPS-Dienst lastet den
 * kleinen Rechner im Drucker aus, und der soll dann G-Code liefern.
 */
export function isPrinting(printerId: number): boolean {
  const status = printerManager.snapshot(printerId)?.status;
  return Boolean(status?.online && BUSY_STATES.has(status.state));
}

/** Wo die Datei eines Drucks liegen kann: zuerst im Cache, wo Cloud-Aufträge landen. */
export function candidatePaths(gcodeFile: string): string[] {
  const name = gcodeFile.split('/').pop() ?? '';
  return name ? [`/cache/${name}`, `/${name}`] : [];
}

/** Die gedruckte Datei eines Drucks sichern und verknüpfen. */
export async function archivePrint(printId: number, options: { sd?: Sd } = {}): Promise<ArchiveOutcome> {
  const print = db
    .prepare('SELECT id, printer_id, task_name, gcode_file, model_id FROM prints WHERE id = ?')
    .get(printId) as PrintRow | undefined;
  if (!print) throw new Error('Druckeintrag nicht gefunden');
  if (print.model_id) return 'already-linked';
  if (CALIBRATION.test(print.task_name)) return 'calibration';

  const access = sdAccess(print.printer_id);
  if (!access) return 'no-access';
  if (isPrinting(access.printer.id)) return 'printer-busy';

  const sd = options.sd ?? realSd;
  const maxBytes = Math.max(config.maxUploadMb * 1024 * 1024, 250 * 1024 * 1024);

  for (const path of candidatePaths(print.gcode_file || `${print.task_name}.3mf`)) {
    let buffer: Buffer;
    try {
      buffer = await sd.download(access.host, access.code, path, maxBytes);
    } catch (error) {
      if (error instanceof SdFileMissing) continue;
      throw error;
    }

    const archived = await archivePrinted(buffer, path.split('/').pop()!, {
      taskName: print.task_name,
      tag: access.printer.model || 'Drucker',
    });
    // Wer inzwischen von Hand verknüpft hat, behält seine Wahl.
    db.prepare('UPDATE prints SET model_id = ?, file_id = ? WHERE id = ? AND model_id IS NULL').run(
      archived.id,
      archived.fileId,
      print.id,
    );
    return 'linked';
  }
  return 'not-on-card';
}

// ---------- Ältere Drucke nachholen ----------

export type CatchUpStatus = {
  running: boolean;
  total: number;
  done: number;
  linked: number;
  skipped: number;
  failed: number;
  /** Warum der Lauf vorzeitig endete, sonst null. */
  note: string | null;
};

const catchUps = new Map<number, { status: CatchUpStatus; finished: Promise<void> }>();

export function catchUpStatus(printerId: number): CatchUpStatus | null {
  return catchUps.get(printerId)?.status ?? null;
}

/**
 * Noch nicht verknüpfte Drucke eines Druckers im Hintergrund nachholen, die
 * neuesten zuerst. Läuft schon ein Durchgang, wird dessen Stand zurückgegeben.
 */
export function startCatchUp(printerId: number, sd: Sd = realSd): { status: CatchUpStatus; finished: Promise<void> } {
  const current = catchUps.get(printerId);
  if (current?.status.running) return current;

  if (!sdAccess(printerId)) throw new Error('Lokale IP und Access-Code für den SD-Karten-Zugriff fehlen');
  if (isPrinting(printerId)) throw new Error('Der Drucker druckt gerade — bitte nach dem Druck nachholen.');

  const ids = (
    db
      .prepare(
        `SELECT id FROM prints
          WHERE printer_id = ? AND model_id IS NULL AND status != 'running'
          ORDER BY started_at DESC, id DESC`,
      )
      .all(printerId) as { id: number }[]
  ).map((row) => row.id);

  const status: CatchUpStatus = { running: true, total: ids.length, done: 0, linked: 0, skipped: 0, failed: 0, note: null };
  const finished = (async () => {
    for (const id of ids) {
      try {
        const outcome = await archivePrint(id, { sd });
        if (outcome === 'printer-busy') {
          status.note = 'Angehalten, weil der Drucker druckt — nach dem Druck erneut starten.';
          break;
        }
        if (outcome === 'linked') status.linked += 1;
        else status.skipped += 1;
      } catch {
        status.failed += 1;
      }
      status.done += 1;
    }
  })().finally(() => {
    status.running = false;
  });

  const job = { status, finished };
  catchUps.set(printerId, job);
  return job;
}

// ---------- Nach jedem Druck ----------

const pending = new Map<number, NodeJS.Timeout>();

function schedule(printId: number, attempt: number, log: Logger, delay: number, busySince: number | null): void {
  clearTimeout(pending.get(printId));
  const timer = setTimeout(() => {
    pending.delete(printId);
    archivePrint(printId)
      .then((outcome) => {
        if (outcome === 'linked') {
          log.info(`Druck ${printId}: gedruckte Datei von der SD-Karte gesichert.`);
        } else if (outcome === 'printer-busy') {
          const since = busySince ?? Date.now();
          if (Date.now() - since < BUSY_GIVE_UP_MS) schedule(printId, attempt, log, BUSY_RETRY_MS, since);
          else log.warn(`Druck ${printId}: Drucker druckt seit Tagen — Sicherung aufgegeben.`);
        } else if (outcome === 'not-on-card') {
          log.warn(`Druck ${printId}: Datei nicht auf der SD-Karte gefunden.`);
        }
      })
      .catch((error: Error) => {
        // Die FTPS-Gegenstelle der Drucker ist launisch: später noch einmal.
        const next = attempt + 1;
        if (next < ATTEMPT_DELAYS_MS.length) schedule(printId, next, log, ATTEMPT_DELAYS_MS[next], busySince);
        else log.warn(`Druck ${printId}: Datei konnte nicht von der SD-Karte gesichert werden: ${error.message}`);
      });
  }, delay);
  timer.unref();
  pending.set(printId, timer);
}

export function startPrintArchive(log: Logger): void {
  printerManager.on('print-ended', ({ printId }: { printId: number }) =>
    schedule(printId, 0, log, ATTEMPT_DELAYS_MS[0], null),
  );
}

export function stopPrintArchive(): void {
  for (const timer of pending.values()) clearTimeout(timer);
  pending.clear();
}
