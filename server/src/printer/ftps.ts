import { spawn } from 'node:child_process';

export type SdFile = {
  path: string;
  name: string;
  dir: string;
  size: number;
  date: string;
  kind: '3mf' | 'gcode';
};

/** Die Datei gibt es auf der Karte nicht (FTP 550). */
export class SdFileMissing extends Error {
  constructor(path: string) {
    super(`Nicht auf der SD-Karte: ${path}`);
    this.name = 'SdFileMissing';
  }
}

class CurlError extends Error {
  constructor(
    message: string,
    readonly exitCode: number | null,
  ) {
    super(message);
  }
}

/**
 * Der FTPS-Dienst der Drucker ist langsam, aber stetig: Ein P1P liefert um
 * 150 KB/s, die Liste eines vollen Cache-Ordners (~800 Dateien) braucht über
 * eine halbe Minute. Statt eines knappen Zeitlimits bricht curl deshalb erst ab,
 * wenn 30 Sekunden lang praktisch nichts mehr kommt.
 */
const STALL_SECONDS = 30;
const STALL_BYTES_PER_SECOND = 256;

/**
 * Führt curl für Implicit-FTPS (Port 990) gegen Bambu-Lab-Drucker aus.
 * Benutzername/Passwort gehen über stdin (`-K -`), tauchen also nie in der
 * Prozessliste auf.
 */
function runCurl(url: string, accessCode: string, maxBytes: number, maxSeconds: number): Promise<Buffer> {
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
        String(maxSeconds),
        '--speed-limit',
        String(STALL_BYTES_PER_SECOND),
        '--speed-time',
        String(STALL_SECONDS),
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
        reject(new CurlError('Datei auf der SD-Karte überschreitet das Größenlimit', null));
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
      } else if (code === 28) {
        reject(new CurlError('Der Drucker antwortet nicht mehr (Zeitüberschreitung beim Lesen der SD-Karte)', code));
      } else {
        reject(new CurlError(errText.trim() || `FTPS-Fehler (Exit ${code})`, code));
      }
    });
  });
}

const queues = new Map<string, Promise<unknown>>();

/**
 * Die Drucker vertragen nur wenige FTP-Sitzungen, und jede kostet sie Rechenzeit.
 * Zugriffe auf denselben Drucker laufen deshalb nacheinander.
 */
function oneAtATime<T>(host: string, work: () => Promise<T>): Promise<T> {
  const previous = queues.get(host) ?? Promise.resolve();
  const next = previous.catch(() => undefined).then(work);
  const tail = next.catch(() => undefined);
  queues.set(host, tail);
  void tail.then(() => {
    if (queues.get(host) === tail) queues.delete(host);
  });
  return next;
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

export function listPrinterSdFiles(host: string, accessCode: string): Promise<SdFile[]> {
  return oneAtATime(host, async () => {
    const results: SdFile[] = [];
    for (const dir of ['/cache', '/']) {
      const url = `ftps://${host}:990${dir.endsWith('/') ? dir : `${dir}/`}`;
      try {
        const buf = await runCurl(url, accessCode, 5 * 1024 * 1024, 300);
        results.push(...parseListing(buf.toString('utf8'), dir));
      } catch (err) {
        if (dir === '/cache') throw err;
      }
    }
    return results;
  });
}

export function downloadPrinterSdFile(
  host: string,
  accessCode: string,
  remotePath: string,
  maxBytes: number,
): Promise<Buffer> {
  if (!remotePath.startsWith('/') || remotePath.includes('..')) {
    return Promise.reject(new Error('Ungültiger SD-Karten-Pfad'));
  }
  const url = `ftps://${host}:990${encodePath(remotePath)}`;
  return oneAtATime(host, () =>
    runCurl(url, accessCode, maxBytes, 3600).catch((error: unknown) => {
      // curl meldet „Datei nicht vorhanden“ (FTP 550) mit Exit 78.
      throw error instanceof CurlError && error.exitCode === 78 ? new SdFileMissing(remotePath) : error;
    }),
  );
}
