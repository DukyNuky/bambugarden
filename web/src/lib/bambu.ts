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
export type OpenMode = 'helper' | 'download' | 'protocol';

const STORAGE_KEY = 'bambugarden.openMode';
const MODES: OpenMode[] = ['helper', 'download', 'protocol'];

export function getOpenMode(): OpenMode {
  const stored = localStorage.getItem(STORAGE_KEY) as OpenMode | null;
  return stored && MODES.includes(stored) ? stored : 'helper';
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
  | { kind: 'download' }
  | { kind: 'protocol'; link: ShareLink }
  | { kind: 'helper-missing'; link: ShareLink; name: string; error?: string };

/**
 * Öffnet eine Datei entsprechend der gewählten Einstellung.
 *
 * Im Helfer-Modus wird bei jedem Klick nachgesehen, ob der Helfer läuft: die
 * Anfrage geht an 127.0.0.1 und ist entweder sofort da oder sofort abgelehnt.
 * Fehlt er, kommt der Link trotzdem zurück, damit der Dialog den Download
 * anbieten kann statt in einer Sackgasse zu enden.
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
  const link = await shareLink(fileId);
  if (!running) return { kind: 'helper-missing', link, name };

  try {
    await openViaHelper(link.downloadUrl, name);
    return { kind: 'helper', name };
  } catch (error) {
    return { kind: 'helper-missing', link, name, error: (error as Error).message };
  }
}
