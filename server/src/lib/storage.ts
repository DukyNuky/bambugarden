import { createHash, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { extname, join } from 'node:path';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { config } from '../config.js';

const gzipAsync = promisify(gzip);

export type StoredFile = {
  filename: string;
  size: number;
  sha256: string;
};

/**
 * Legt einen Upload unter einem kollisionsfreien Namen im Volume ab.
 * Rohe .gcode-Dateien werden automatisch gzip-komprimiert (~80 % kleiner)
 * und beim Download transparent wieder entpackt.
 */
export async function storeBuffer(buffer: Buffer, originalName: string): Promise<StoredFile> {
  const ext = extname(originalName).toLowerCase().slice(0, 12);
  const sha256 = createHash('sha256').update(buffer).digest('hex');

  if (ext === '.gcode') {
    const compressed = await gzipAsync(buffer, { level: 6 });
    const filename = `${randomUUID()}.gcode.gz`;
    await fs.writeFile(join(config.filesDir, filename), compressed);
    return { filename, size: compressed.length, sha256 };
  }

  const filename = `${randomUUID()}${ext}`;
  await fs.writeFile(join(config.filesDir, filename), buffer);

  return { filename, size: buffer.length, sha256 };
}

export async function storeThumbnail(buffer: Buffer, ext = '.png'): Promise<string> {
  const filename = `${randomUUID()}${ext}`;
  await fs.writeFile(join(config.thumbsDir, filename), buffer);
  return filename;
}

export async function deleteFile(filename: string): Promise<void> {
  await fs.rm(join(config.filesDir, filename), { force: true });
}

export async function deleteThumbnail(filename: string): Promise<void> {
  await fs.rm(join(config.thumbsDir, filename), { force: true });
}

/** Zwischengelegtes Dreiecksnetz der 3D-Vorschau wegräumen. */
export async function deleteMesh(fileId: number): Promise<void> {
  await fs.rm(join(config.meshDir, `${fileId}.bgm`), { force: true });
}

const UNSAFE_IN_FILENAME = new RegExp('[\\u0000-\\u001f\\u007f"/\\\\]', 'g');

/**
 * Dateinamen für Downloads entschärfen: Bambu Studio und Browser sollen einen
 * sinnvollen Namen sehen, aber nichts darf aus dem Zielordner ausbrechen.
 */
export function safeName(name: string): string {
  return name.replace(UNSAFE_IN_FILENAME, '_').replace(/^\.+/, '').slice(0, 180) || 'download';
}
