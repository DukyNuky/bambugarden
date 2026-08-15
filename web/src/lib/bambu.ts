import { api } from './api';

export type ShareLink = {
  downloadUrl: string;
  bambuStudioUrl: string;
  expiresInMinutes: number;
};

/**
 * Wie ein Druckfile geöffnet wird.
 *
 * 'download' — Datei herunterladen. Ein Doppelklick öffnet sie über die
 *   Dateizuordnung in Bambu Studio. Funktioniert immer, kostet einen Klick mehr.
 * 'protocol' — bambustudio:// aufrufen. Bambu Studio lädt die Datei selbst,
 *   akzeptiert dabei aber nur Adressen aus seiner eigenen Liste erlaubter
 *   Hosts (MakerWorld & Co.) und lehnt selbstgehostete Instanzen mit dem
 *   Hinweis ab, die Datei manuell herunterzuladen. Deshalb nicht die Vorgabe.
 */
export type OpenMode = 'download' | 'protocol';

const STORAGE_KEY = 'bambugarden.openMode';

export function getOpenMode(): OpenMode {
  return localStorage.getItem(STORAGE_KEY) === 'protocol' ? 'protocol' : 'download';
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
 * Ruft das `bambustudio://`-Protokoll auf. Der Browser meldet nicht zurück, ob
 * die Anwendung gestartet ist — der Aufrufer sollte deshalb immer auch den
 * Download anbieten.
 */
export async function openInBambuStudio(fileId: number): Promise<ShareLink> {
  const link = await shareLink(fileId);
  window.location.href = link.bambuStudioUrl;
  return link;
}

/**
 * Öffnet eine Datei entsprechend der gewählten Einstellung. Gibt den Share-Link
 * zurück, wenn ein Dialog gezeigt werden soll, sonst null.
 */
export async function openPrintFile(fileId: number): Promise<ShareLink | null> {
  if (getOpenMode() === 'protocol') return openInBambuStudio(fileId);
  downloadFile(fileId);
  return null;
}
