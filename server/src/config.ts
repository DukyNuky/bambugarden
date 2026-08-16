import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DATA_DIR = process.env.DATA_DIR ?? '/data';
const FILES_DIR = join(DATA_DIR, 'files');
const THUMBS_DIR = join(DATA_DIR, 'thumbs');
/** Aus STL/3MF extrahierte Dreiecksnetze — reiner Cache, jederzeit löschbar. */
const MESH_DIR = join(DATA_DIR, 'meshes');

for (const dir of [DATA_DIR, FILES_DIR, THUMBS_DIR, MESH_DIR]) {
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
}

/**
 * Das Session-Secret darf sich über Neustarts nicht ändern, sonst fliegen alle
 * Logins raus. Wenn keins vorgegeben ist, wird einmalig eins ins Volume gelegt.
 */
function resolveSecret(): string {
  const fromEnv = process.env.SESSION_SECRET?.trim();
  if (fromEnv) return fromEnv;

  const secretFile = join(DATA_DIR, '.session-secret');
  if (existsSync(secretFile)) return readFileSync(secretFile, 'utf8').trim();

  const generated = randomBytes(32).toString('hex');
  writeFileSync(secretFile, generated, { mode: 0o600 });
  return generated;
}

/**
 * Gemeinsames Geheimnis zwischen Instanz und dem Bambu-Studio-Helfer auf dem
 * Desktop. Der Helfer nimmt nur Öffnen-Wünsche an, die dieses Token
 * mitbringen — es liegt deshalb wie das Session-Secret im Volume und bleibt
 * über Neustarts gleich, sonst müsste der Helfer nach jedem Redeploy neu
 * installiert werden.
 */
function resolveHelperToken(): string {
  const tokenFile = join(DATA_DIR, '.helper-token');
  if (existsSync(tokenFile)) return readFileSync(tokenFile, 'utf8').trim();

  const generated = randomBytes(24).toString('base64url');
  writeFileSync(tokenFile, generated, { mode: 0o600 });
  return generated;
}

function bool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}

export const config = {
  port: Number(process.env.PORT ?? 8080),
  host: process.env.HOST ?? '0.0.0.0',

  dataDir: DATA_DIR,
  filesDir: FILES_DIR,
  thumbsDir: THUMBS_DIR,
  meshDir: MESH_DIR,
  dbPath: join(DATA_DIR, 'bambugarden.sqlite'),

  sessionSecret: resolveSecret(),
  helperToken: resolveHelperToken(),
  sessionDays: Number(process.env.SESSION_DAYS ?? 30),
  secureCookie: bool(process.env.SECURE_COOKIE, false),

  /** Beim allerersten Start angelegter Admin. */
  adminUser: process.env.ADMIN_USER ?? 'admin',
  adminPassword: process.env.ADMIN_PASSWORD ?? '',

  maxUploadMb: Number(process.env.MAX_UPLOAD_MB ?? 512),

  /**
   * Öffentlich erreichbare Basis-URL der Instanz. Wird für die
   * "In Bambu Studio öffnen"-Links gebraucht, weil Bambu Studio die Datei
   * selbst herunterlädt und dafür eine von außen auflösbare URL braucht.
   */
  publicUrl: (process.env.PUBLIC_URL ?? '').replace(/\/+$/, ''),

  /**
   * Das Protokoll-Schema von Bambu Studio ist nicht offiziell dokumentiert und
   * hat sich zwischen Versionen schon geändert. Deshalb als Template
   * konfigurierbar: {url} wird durch die URL-kodierte Download-URL ersetzt,
   * {name} durch den URL-kodierten Dateinamen.
   */
  bambuStudioUrlTemplate:
    process.env.BAMBU_STUDIO_URL_TEMPLATE ?? 'bambustudio://open?file={url}&name={name}',

  /** MakerWorld-Links beim Anlegen mit Titel/Bild anreichern. */
  fetchWishlistMetadata: bool(process.env.FETCH_WISHLIST_METADATA, true),
};

export type Config = typeof config;
