import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';

/**
 * Bambu Studio lädt die Datei selbst herunter und schickt dabei keine
 * Session-Cookies mit. Deshalb bekommt der Download-Link ein kurzlebiges,
 * signiertes Token statt Cookie-Auth.
 */
const DEFAULT_TTL_MINUTES = 120;

export function createDownloadToken(fileId: number, ttlMinutes = DEFAULT_TTL_MINUTES): string {
  const exp = Date.now() + ttlMinutes * 60_000;
  const payload = `${fileId}.${exp}`;
  const sig = createHmac('sha256', config.sessionSecret).update(payload).digest('base64url');
  return `${exp}.${sig}`;
}

export function verifyDownloadToken(fileId: number, token: string): boolean {
  const [expRaw, sig] = token.split('.');
  const exp = Number(expRaw);
  if (!sig || !Number.isFinite(exp) || Date.now() > exp) return false;

  const expected = createHmac('sha256', config.sessionSecret)
    .update(`${fileId}.${exp}`)
    .digest('base64url');

  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Baut die `bambustudio://`-URL. Das Schema ist von Bambu nicht dokumentiert,
 * deshalb kommt das Template aus der Konfiguration und lässt sich anpassen,
 * falls eine Bambu-Studio-Version es ändert.
 */
export function bambuStudioUrl(downloadUrl: string, filename: string): string {
  return config.bambuStudioUrlTemplate
    .replace('{url}', encodeURIComponent(downloadUrl))
    .replace('{rawurl}', downloadUrl)
    .replace('{name}', encodeURIComponent(filename));
}

/** Absolute URL für externe Clients — PUBLIC_URL, sonst aus dem Request abgeleitet. */
export function absoluteUrl(path: string, requestOrigin: string): string {
  const base = config.publicUrl || requestOrigin;
  return `${base.replace(/\/+$/, '')}${path}`;
}
