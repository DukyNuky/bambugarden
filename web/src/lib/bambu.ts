import { api } from './api';

export type ShareLink = {
  downloadUrl: string;
  bambuStudioUrl: string;
  expiresInMinutes: number;
};

export function shareLink(fileId: number): Promise<ShareLink> {
  return api.post<ShareLink>(`/api/files/${fileId}/share`);
}

/**
 * Öffnet die Datei in Bambu Studio. Der Aufruf des `bambustudio://`-Protokolls
 * schlägt still fehl, wenn Bambu Studio nicht installiert ist — der Browser
 * meldet das nicht zurück. Deshalb gibt die Funktion den Link mit zurück,
 * damit die UI eine Alternative anbieten kann.
 */
export async function openInBambuStudio(fileId: number): Promise<ShareLink> {
  const link = await shareLink(fileId);
  window.location.href = link.bambuStudioUrl;
  return link;
}

export function downloadFile(fileId: number): void {
  window.location.href = `/api/files/${fileId}/download`;
}
