/**
 * Dateien und Angaben zu einem MakerWorld-Modell holen.
 *
 * Die Steckbriefdaten (Titel, Bild, Designer, Lizenz, Dateiliste) gibt die
 * offene JSON-API auch ohne Anmeldung heraus. Die eigentlichen Dateien nicht:
 * dort antwortet MakerWorld mit „Please log in to download models.“ Deshalb
 * wird für den Download das Bambu-Cloud-Token verwendet, das für den Drucker
 * ohnehin hinterlegt ist — MakerWorld gehört zu Bambu und nimmt dasselbe
 * Bearer-Token an.
 *
 * Wie überall bei den nicht dokumentierten Bambu-APIs gilt: defensiv lesen,
 * bei Unbekanntem aufgeben und eine lesbare Meldung nach oben reichen.
 */

import type { CloudRegion } from '../printer/cloud.js';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/** Obergrenzen, damit ein Import nicht das ganze Volume füllt. */
const MAX_FILE_BYTES = 300 * 1024 * 1024;
const MAX_TOTAL_BYTES = 600 * 1024 * 1024;
const MAX_FILES = 12;

function apiBase(region: CloudRegion): string {
  return region === 'cn' ? 'https://makerworld.com.cn' : 'https://makerworld.com';
}

export function makerworldDesignId(url: string): string | null {
  const match = url.match(/makerworld\.com(?:\.cn)?\/[^?#]*\/?models\/(\d+)/i);
  return match?.[1] ?? null;
}

export type MakerworldDesign = {
  id: number;
  title: string;
  description: string;
  designer?: string;
  license?: string;
  coverUrl?: string;
  tags: string[];
  /** Instanz („Print Profile“), deren 3MF beim Import geholt wird. */
  defaultInstanceId?: number;
  /** Rohdateien des Designs; `url` ist nur bei angemeldetem Abruf gefüllt. */
  modelFiles: { name: string; url?: string; size?: number }[];
  /** Modelle, die erst mit Punkten freigeschaltet werden müssen. */
  needsRedeem: boolean;
};

/** Tags, nach denen im Fließtext kein Umbruch stehen soll. */
const INLINE_TAGS = /^(a|b|i|em|strong|span|u|s|code|small|sub|sup|mark)$/i;

/**
 * Aus dem HTML-Beschreibungstext von MakerWorld einen lesbaren Absatz machen.
 * MakerWorld mischt eigene Elemente (`<boosttitle>` &c.) unter — deshalb wird
 * nach jedem schließenden Nicht-Inline-Tag umgebrochen statt nach einer Liste
 * bekannter Namen.
 */
function plainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/([a-z][\w-]*)\s*>/gi, (tag, name: string) => (INLINE_TAGS.test(name) ? tag : '\n'))
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;|\u00a0/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 4000);
}

function authHeaders(token?: string): Record<string, string> {
  return {
    'User-Agent': BROWSER_UA,
    Accept: 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

/**
 * Steckbrief eines Designs. Mit Token liefert MakerWorld zusätzlich die
 * signierten Links auf die Rohdateien mit.
 */
export async function fetchDesign(
  designId: string,
  options: { token?: string; region?: CloudRegion } = {},
): Promise<MakerworldDesign | null> {
  const response = await fetch(
    `${apiBase(options.region ?? 'eu')}/api/v1/design-service/design/${designId}`,
    { headers: authHeaders(options.token), signal: AbortSignal.timeout(20_000) },
  ).catch(() => null);

  if (!response?.ok) return null;

  const data = (await response.json().catch(() => null)) as any;
  if (!data?.title) return null;

  const files = Array.isArray(data?.designExtension?.model_files)
    ? data.designExtension.model_files
    : [];

  return {
    id: Number(data.id),
    title: String(data.title),
    description: typeof data.summary === 'string' ? plainText(data.summary) : '',
    designer: data.designCreator?.name || undefined,
    license: data.license || undefined,
    coverUrl: data.coverUrl || undefined,
    tags: (Array.isArray(data.tags) ? data.tags : []).map(String).filter(Boolean).slice(0, 8),
    defaultInstanceId:
      Number(data.defaultInstanceId) || Number(data.instances?.[0]?.id) || undefined,
    modelFiles: files
      .filter((file: any) => !file?.isDir && typeof file?.modelName === 'string')
      .map((file: any) => ({
        name: String(file.modelName),
        url: typeof file.modelUrl === 'string' && file.modelUrl ? file.modelUrl : undefined,
        size: Number(file.modelSize) || undefined,
      })),
    needsRedeem: Boolean(data.isPointRedeemable) && !data.isAlreadyRedeemed,
  };
}

export type FetchedFile = { name: string; buffer: Buffer };

async function download(url: string, token?: string): Promise<Buffer | null> {
  const response = await fetch(url, {
    headers: { 'User-Agent': BROWSER_UA, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    redirect: 'follow',
    signal: AbortSignal.timeout(180_000),
  }).catch(() => null);

  if (!response?.ok) return null;

  const announced = Number(response.headers.get('content-length'));
  if (Number.isFinite(announced) && announced > MAX_FILE_BYTES) return null;

  const buffer = Buffer.from(await response.arrayBuffer());
  if (!buffer.length || buffer.length > MAX_FILE_BYTES) return null;
  return buffer;
}

/**
 * Signierten Link auf die 3MF einer Instanz besorgen. MakerWorld antwortet je
 * nach Endpunkt-Version mit einem JSON-Umschlag oder gleich mit der Datei —
 * beides wird hier abgefangen.
 */
async function instance3mf(
  instanceId: number,
  token: string,
  region: CloudRegion,
): Promise<Buffer | null> {
  const response = await fetch(
    `${apiBase(region)}/api/v1/design-service/instance/${instanceId}/f3mf?type=download`,
    { headers: authHeaders(token), signal: AbortSignal.timeout(60_000) },
  ).catch(() => null);

  if (!response?.ok) return null;

  const type = response.headers.get('content-type') ?? '';
  if (!type.includes('json')) {
    const buffer = Buffer.from(await response.arrayBuffer());
    return buffer.length && buffer.length <= MAX_FILE_BYTES ? buffer : null;
  }

  const data = (await response.json().catch(() => null)) as any;
  const url = data?.url ?? data?.downloadUrl ?? data?.data?.url;
  return typeof url === 'string' && url ? download(url, token) : null;
}

/** Ein Dateiname, der weder leer ist noch die falsche Endung trägt. */
function threeMfName(title: string): string {
  const base = title.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 120) || 'makerworld';
  return `${base}.3mf`;
}

export type ImportedFiles = {
  files: FetchedFile[];
  /** Warum nichts (oder nicht alles) geholt werden konnte. */
  warning?: string;
};

/**
 * Die druckbaren Dateien eines Designs holen: zuerst die fertig geslicte 3MF
 * der Standard-Instanz, und nur wenn es die nicht gibt, die rohen STL-Dateien.
 */
export async function fetchDesignFiles(
  design: MakerworldDesign,
  token: string,
  region: CloudRegion = 'eu',
): Promise<ImportedFiles> {
  if (design.needsRedeem) {
    return { warning: 'Das Modell muss auf MakerWorld erst mit Punkten freigeschaltet werden.', files: [] };
  }

  if (design.defaultInstanceId) {
    const buffer = await instance3mf(design.defaultInstanceId, token, region);
    if (buffer) return { files: [{ name: threeMfName(design.title), buffer }] };
  }

  const withUrl = design.modelFiles.filter((file) => file.url).slice(0, MAX_FILES);
  const files: FetchedFile[] = [];
  let total = 0;

  for (const file of withUrl) {
    const buffer = await download(file.url!, token);
    if (!buffer) continue;
    if (total + buffer.length > MAX_TOTAL_BYTES) break;
    total += buffer.length;
    files.push({ name: file.name, buffer });
  }

  if (files.length) return { files };
  return {
    files: [],
    warning:
      'MakerWorld hat die Dateien nicht herausgegeben — meist ist das Cloud-Token abgelaufen. Bitte in den Drucker-Einstellungen neu anmelden.',
  };
}

/** Vorschaubilder sollen die Übersicht nicht ausbremsen. */
const MAX_COVER_BYTES = 6 * 1024 * 1024;

/**
 * Titelbild als Vorschaubild des Models. Die Originale bei MakerWorld sind
 * gern über ein Megabyte groß — der Bilddienst liefert auf Zuruf eine
 * verkleinerte Fassung, und die reicht für eine Kachel vollkommen.
 */
export async function fetchCover(url: string): Promise<{ buffer: Buffer; ext: string } | null> {
  const scaled = /bblmw\.com/i.test(url)
    ? `${url}${url.includes('?') ? '&' : '?'}x-oss-process=image/resize,w_720/quality,q_85`
    : null;

  for (const candidate of [scaled, url].filter(Boolean) as string[]) {
    const response = await fetch(candidate, {
      headers: { 'User-Agent': BROWSER_UA },
      redirect: 'follow',
      signal: AbortSignal.timeout(30_000),
    }).catch(() => null);
    if (!response?.ok) continue;

    const type = response.headers.get('content-type') ?? '';
    const buffer = Buffer.from(await response.arrayBuffer());
    if (!buffer.length || buffer.length > MAX_COVER_BYTES) continue;

    const ext = type.includes('webp')
      ? '.webp'
      : type.includes('png')
        ? '.png'
        : type.includes('jpeg') || /\.jpe?g(\?|$)/i.test(candidate)
          ? '.jpg'
          : '.png';
    return { buffer, ext };
  }

  return null;
}
