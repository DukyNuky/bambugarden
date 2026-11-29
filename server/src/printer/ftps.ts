import { spawn } from 'node:child_process';

export type SdFile = {
  path: string;
  name: string;
  dir: string;
  size: number;
  date: string;
  kind: '3mf' | 'gcode';
};

/**
 * Führt curl für Implicit-FTPS (Port 990) gegen Bambu-Lab-Drucker aus.
 * Benutzername/Passwort gehen über stdin (`-K -`), tauchen also nie in der
 * Prozessliste auf. curl beherrscht die Besonderheiten aller Bambu-Firmwares
 * (ESP32-P1-Serie ebenso wie X1/A1/H2/H3) zuverlässig.
 */
function runCurl(
  url: string,
  accessCode: string,
  maxBytes: number,
  timeoutSec: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      'curl',
      [
        '-sS',
        '-k',
        '--fail',
        '--connect-timeout',
        '8',
        '--max-time',
        String(timeoutSec),
        '-K',
        '-',
        url,
      ],
      { stdio: ['pipe', 'pipe', 'pipe'] },
    );

    const safePass = accessCode.replace(/["\\\r\n]/g, '');
    child.stdin.end(`user = "bblp:${safePass}"\n`);

    const chunks: Buffer[] = [];
    let total = 0;
    let errText = '';
    let aborted = false;

    child.stdout.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        aborted = true;
        child.kill('SIGKILL');
        reject(new Error('Datei auf der SD-Karte überschreitet das Größenlimit'));
        return;
      }
      chunks.push(chunk);
    });

    child.stderr.on('data', (chunk: Buffer) => {
      errText += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      if (!aborted) reject(err);
    });

    child.on('close', (code) => {
      if (aborted) return;
      if (code === 0) {
        resolve(Buffer.concat(chunks));
      } else {
        const msg = errText.trim() || `FTPS-Fehler (Exit ${code})`;
        reject(new Error(msg));
      }
    });
  });
}

function encodePath(remotePath: string): string {
  return remotePath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function parseListing(raw: string, dir: string): SdFile[] {
  const files: SdFile[] = [];
  const prefix = dir.endsWith('/') ? dir : `${dir}/`;

  for (const line of raw.split(/\r?\n/)) {
    if (!line || line.startsWith('d')) continue;
    const match = /^-\S+\s+\d+\s+\S+\s+\S+\s+(\d+)\s+([A-Za-z]{3}\s+\d+\s+[\d:]+)\s+(.+)$/.exec(line);
    if (!match) continue;
    const size = Number(match[1]);
    const date = match[2].trim();
    const name = match[3].trim();
    if (!/\.(3mf|gcode)$/i.test(name)) continue;
    const kind: '3mf' | 'gcode' = /\.3mf$/i.test(name) ? '3mf' : 'gcode';
    files.push({ path: `${prefix}${name}`, name, dir, size, date, kind });
  }
  return files;
}

export async function listPrinterSdFiles(host: string, accessCode: string): Promise<SdFile[]> {
  const results: SdFile[] = [];
  for (const dir of ['/cache', '/']) {
    const url = `ftps://${host}:990${dir.endsWith('/') ? dir : `${dir}/`}`;
    try {
      const buf = await runCurl(url, accessCode, 5 * 1024 * 1024, 60);
      results.push(...parseListing(buf.toString('utf8'), dir));
    } catch (err) {
      if (dir === '/cache') throw err;
    }
  }
  return results;
}

export async function downloadPrinterSdFile(
  host: string,
  accessCode: string,
  remotePath: string,
  maxBytes: number,
): Promise<Buffer> {
  if (!remotePath.startsWith('/') || remotePath.includes('..')) {
    throw new Error('Ungültiger SD-Karten-Pfad');
  }
  const url = `ftps://${host}:990${encodePath(remotePath)}`;
  return runCurl(url, accessCode, maxBytes, 120);
}
