/**
 * Dateiliste der SD-Karte, im Hintergrund gelesen und zwischengespeichert.
 *
 * Ein voller Cache-Ordner braucht beim P1P über eine halbe Minute — länger,
 * als ein Reverse-Proxy auf eine Antwort wartet. Eine Anfrage wartet deshalb
 * höchstens `waitMs` und meldet sonst „lädt noch“; die Oberfläche fragt nach.
 */

import { listPrinterSdFiles, type SdFile } from './ftps.js';

type Entry = { files?: SdFile[]; at?: number; error?: string; pending?: Promise<void> };

export type SdListing = { files: SdFile[]; at: number | null; loading: boolean; error: string | null };

const entries = new Map<number, Entry>();

/** Älter als das wird eine gespeicherte Liste beim nächsten Abruf neu gelesen. */
const STALE_MS = 10 * 60_000;

export async function sdListing(
  printerId: number,
  access: { host: string; code: string },
  options: { refresh?: boolean; waitMs?: number; list?: typeof listPrinterSdFiles } = {},
): Promise<SdListing> {
  let entry = entries.get(printerId);
  if (!entry) {
    entry = {};
    entries.set(printerId, entry);
  }

  const stale = !entry.at || Date.now() - entry.at > STALE_MS;
  if (!entry.pending && (options.refresh || stale)) {
    const current = entry;
    const list = options.list ?? listPrinterSdFiles;
    current.pending = list(access.host, access.code)
      .then((files) => {
        current.files = files;
        current.at = Date.now();
        current.error = undefined;
      })
      .catch((error: Error) => {
        current.error = error.message;
      })
      .finally(() => {
        current.pending = undefined;
      });
  }

  if (entry.pending) {
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([
      entry.pending,
      new Promise((resolve) => {
        timer = setTimeout(resolve, options.waitMs ?? 20_000);
      }),
    ]);
    clearTimeout(timer);
  }

  return {
    files: entry.files ?? [],
    at: entry.at ?? null,
    loading: Boolean(entry.pending),
    error: entry.error ?? null,
  };
}

/** Nach geänderten Zugangsdaten nicht mehr die alte Liste (oder den alten Fehler) zeigen. */
export function forgetSdListing(printerId: number): void {
  entries.delete(printerId);
}
