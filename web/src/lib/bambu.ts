import { api } from './api';
import { openViaHelper, probeHelper } from './helper';

export type ShareLink = {
  downloadUrl: string;
  bambuStudioUrl: string;
  expiresInMinutes: number;
};

/**
 * Wie ein Druckfile geöffnet wird.
 *
 * 'helper' — der BambuGarden-Helfer auf dem eigenen Rechner holt die Datei und
 *   startet Bambu Studio. Der einzige Weg, der ohne Download-Ordner auskommt,
 *   dafür muss der Helfer einmalig installiert sein.
 * 'download' — Datei herunterladen. Ein Doppelklick öffnet sie über die
 *   Dateizuordnung in Bambu Studio. Funktioniert immer, kostet einen Klick mehr.
 * 'protocol' — bambustudio:// aufrufen. Bambu Studio lädt die Datei selbst,
 *   akzeptiert dabei aber nur Adressen aus seiner eigenen Liste erlaubter
 *   Hosts (MakerWorld & Co.) und lehnt selbstgehostete Instanzen mit dem
 *   Hinweis ab, die Datei manuell herunterzuladen. Deshalb nicht die Vorgabe.
 */
export type OpenMode = 'auto' | 'helper' | 'download' | 'protocol';

const STORAGE_KEY = 'bambugarden.openMode';
const MODES: OpenMode[] = ['auto', 'helper', 'download', 'protocol'];

export function getOpenMode(): OpenMode {
  const stored = localStorage.getItem(STORAGE_KEY) as OpenMode | null;
  return stored && MODES.includes(stored) ? stored : 'protocol';
}

export function setOpenMode(mode: OpenMode): void {
  localStorage.setItem(STORAGE_KEY, mode);
}

export function shareLink(fileId: number): Promise<ShareLink> {
  return api.post<ShareLink>(`/api/files/${fileId}/share`);
}

export function downloadFile(fileId: number): void {
  // Der Server setzt Content-Disposition mit dem Originalnamen.
  const anchor = document.createElement('a');
  anchor.href = `/api/files/${fileId}/download`;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

/**
 * Ergebnis eines Öffnen-Versuchs. Der Aufrufer zeigt daraufhin eine kurze
 * Rückmeldung oder — wenn der Helfer fehlt — den Installationsdialog.
 */
export type OpenOutcome =
  | { kind: 'helper'; name: string }
  | { kind: 'direct'; name: string }
  | { kind: 'download' }
  | { kind: 'protocol'; link: ShareLink }
  | { kind: 'helper-missing'; link: ShareLink; name: string; error?: string };

/**
 * Öffnet eine Datei entsprechend der gewählten Einstellung.
 *
 * Im Auto-Modus wird kurz geprüft, ob der Helfer läuft. Falls ja, öffnet er
 * direkt in Bambu Studio; falls nein, startet ohne Umweg der Direkt-Download
 * mit korrektem 3MF/STL-MIME-Typ (mit „Ähnliche Dateien immer öffnen“ im
 * Browser startet Bambu Studio damit ebenfalls per 1 Klick, ganz ohne Helfer).
 */
export async function openPrintFile(fileId: number, name = ''): Promise<OpenOutcome> {
  const mode = getOpenMode();

  if (mode === 'download') {
    downloadFile(fileId);
    return { kind: 'download' };
  }

  if (mode === 'protocol') {
    const link = await shareLink(fileId);
    window.location.href = link.bambuStudioUrl;
    return { kind: 'protocol', link };
  }

  const running = await probeHelper();
  if (!running) {
    if (mode === 'auto') {
      downloadFile(fileId);
      return { kind: 'direct', name };
    }
    const link = await shareLink(fileId);
    return { kind: 'helper-missing', link, name };
  }

  const link = await shareLink(fileId);
  try {
    await openViaHelper(link.downloadUrl, name);
    return { kind: 'helper', name };
  } catch (error) {
    if (mode === 'auto') {
      downloadFile(fileId);
      return { kind: 'direct', name };
    }
    return { kind: 'helper-missing', link, name, error: (error as Error).message };
  }
}
