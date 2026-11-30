/**
 * Gedruckte Dateien automatisch archivieren.
 *
 * Nach jedem Druck liegt die Platte (eine geslicte 3MF) auf der SD-Karte des
 * Druckers — Cloud-Aufträge im Ordner /cache. Ist für den Drucker die lokale
 * IP samt Access-Code hinterlegt, holt BambuGarden sie per FTPS ab, legt sie
 * in die Bibliothek und verknüpft den Druck damit. Damit landen auch Drucke
 * eigener Projekte in der Bibliothek, und „Nochmal“ öffnet genau diese Platte.
 */

import { config } from '../config.js';
import { db } from '../db/index.js';
import { archivePrinted } from '../lib/library.js';
import { downloadPrinterSdFile, listPrinterSdFiles, type SdFile } from './ftps.js';
import { printerManager, type PrinterRow } from './manager.js';

type Logger = { info: (message: string) => void; warn: (message: string) => void };

type Sd = { list: typeof listPrinterSdFiles; download: typeof downloadPrinterSdFile };
const realSd: Sd = { list: listPrinterSdFiles, download: downloadPrinterSdFile };

type PrintRow = {
  id: number;
  printer_id: number | null;
  task_name: string;
  gcode_file: string | null;
  model_id: number | null;
};

export type ArchiveOutcome = 'linked' | 'already-linked' | 'calibration' | 'no-access' | 'not-on-card';

/** Kalibrierdrucke legt Bambu Studio selbst an; sie gehören nicht in die Bibliothek. */
const CALIBRATION = /_calib_mode$/i;

/** Wartezeiten bis zum ersten Versuch und den Wiederholungen nach Fehlern. */
const ATTEMPT_DELAYS_MS = [60_000, 5 * 60_000, 15 * 60_000];

function sdAccess(printerId: number | null): { printer: PrinterRow; host: string; code: string } | null {
  if (!printerId) return null;
  const printer = db.prepare('SELECT * FROM printers WHERE id = ?').get(printerId) as PrinterRow | undefined;
  const host = printer?.host?.trim();
  const code = printer?.access_code?.trim();
  return printer && host && code ? { printer, host, code } : null;
}

/** Die Datei eines Drucks auf der Karte: zuerst im Cache, wo Cloud-Aufträge landen. */
export function findOnCard(files: SdFile[], gcodeFile: string): SdFile | undefined {
  const wanted = (gcodeFile.split('/').pop() ?? '').toLowerCase();
  if (!wanted) return undefined;
  const hits = files.filter((file) => file.name.toLowerCase() === wanted);
  return hits.find((file) => file.dir === '/cache') ?? hits[0];
}

/**
 * Die gedruckte Datei eines Drucks sichern und verknüpfen. `files` erspart
 * beim Nachholen vieler Drucke das wiederholte Auflisten der Karte.
 */
export async function archivePrint(
  printId: number,
  options: { files?: SdFile[]; sd?: Sd } = {},
): Promise<ArchiveOutcome> {
  const print = db
    .prepare('SELECT id, printer_id, task_name, gcode_file, model_id FROM prints WHERE id = ?')
    .get(printId) as PrintRow | undefined;
  if (!print) throw new Error('Druckeintrag nicht gefunden');
  if (print.model_id) return 'already-linked';
  if (CALIBRATION.test(print.task_name)) return 'calibration';

  const access = sdAccess(print.printer_id);
  if (!access) return 'no-access';

  const sd = options.sd ?? realSd;
  const files = options.files ?? (await sd.list(access.host, access.code));
  const file = findOnCard(files, print.gcode_file || `${print.task_name}.3mf`);
  if (!file) return 'not-on-card';

  const maxBytes = Math.max(config.maxUploadMb * 1024 * 1024, 250 * 1024 * 1024);
  const buffer = await sd.download(access.host, access.code, file.path, maxBytes);
  const archived = await archivePrinted(buffer, file.name, {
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

export type CatchUpResult = { linked: number; skipped: number; failed: number; lastId: number; more: boolean };

/**
 * Ältere, noch nicht verknüpfte Drucke eines Druckers nachholen — in kleinen
 * Portionen, damit keine Anfrage minutenlang läuft. `after` ist die letzte
 * bearbeitete Druck-ID der vorigen Portion.
 */
export async function archiveMissing(
  printerId: number,
  after = 0,
  limit = 5,
  sd: Sd = realSd,
): Promise<CatchUpResult> {
  const access = sdAccess(printerId);
  if (!access) throw new Error('Lokale IP und Access-Code für den SD-Karten-Zugriff fehlen');

  const candidates = db
    .prepare(
      `SELECT id FROM prints
        WHERE printer_id = ? AND model_id IS NULL AND status != 'running' AND id > ?
        ORDER BY id LIMIT ?`,
    )
    .all(printerId, after, limit + 1) as { id: number }[];

  const batch = candidates.slice(0, limit);
  const result: CatchUpResult = { linked: 0, skipped: 0, failed: 0, lastId: after, more: candidates.length > limit };
  if (batch.length === 0) return result;

  const files = await sd.list(access.host, access.code);
  for (const { id } of batch) {
    try {
      const outcome = await archivePrint(id, { files, sd });
      if (outcome === 'linked') result.linked += 1;
      else result.skipped += 1;
    } catch {
      result.failed += 1;
    }
    result.lastId = id;
  }
  return result;
}

const pending = new Map<number, NodeJS.Timeout>();

function schedule(printId: number, attempt: number, log: Logger): void {
  clearTimeout(pending.get(printId));
  const timer = setTimeout(() => {
    pending.delete(printId);
    archivePrint(printId)
      .then((outcome) => {
        if (outcome === 'linked') log.info(`Druck ${printId}: gedruckte Datei von der SD-Karte gesichert.`);
        else if (outcome === 'not-on-card') log.warn(`Druck ${printId}: Datei nicht auf der SD-Karte gefunden.`);
      })
      .catch((error: Error) => {
        // Die FTPS-Gegenstelle der Drucker ist launisch: später noch einmal.
        if (attempt + 1 < ATTEMPT_DELAYS_MS.length) schedule(printId, attempt + 1, log);
        else log.warn(`Druck ${printId}: Datei konnte nicht von der SD-Karte gesichert werden: ${error.message}`);
      });
  }, ATTEMPT_DELAYS_MS[attempt]);
  timer.unref();
  pending.set(printId, timer);
}

export function startPrintArchive(log: Logger): void {
  printerManager.on('print-ended', ({ printId }: { printId: number }) => schedule(printId, 0, log));
}

export function stopPrintArchive(): void {
  for (const timer of pending.values()) clearTimeout(timer);
  pending.clear();
}
