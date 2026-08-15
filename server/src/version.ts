import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

export type BuildInfo = {
  version: string;
  /** Kurzer Commit-Hash des Standes, aus dem das Image gebaut wurde. */
  commit: string;
  /** Wann das Image gebaut wurde (ISO). 'unbekannt' außerhalb von Docker. */
  buildTime: string;
  /** Wann dieser Container gestartet ist — das ist die Deploy-Zeit des Stacks. */
  startedAt: string;
};

function readJson(path: string): Record<string, unknown> | null {
  try {
    return existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Commit aus dem Arbeitsverzeichnis lesen — nur für den Entwicklungsbetrieb. */
function commitFromGit(): string | null {
  for (const candidate of [resolve(here, '../..'), resolve(here, '../../..'), process.cwd()]) {
    const head = join(candidate, '.git', 'HEAD');
    if (!existsSync(head)) continue;

    try {
      const content = readFileSync(head, 'utf8').trim();
      if (!content.startsWith('ref:')) return content.slice(0, 8);

      const refPath = join(candidate, '.git', content.slice(4).trim());
      if (existsSync(refPath)) return readFileSync(refPath, 'utf8').trim().slice(0, 8);
    } catch {
      // Nächsten Kandidaten versuchen.
    }
  }
  return null;
}

/**
 * Die Angaben stammen aus `build-info.json`, das der Dockerfile beim Bauen des
 * Images erzeugt. Läuft der Server ohne Container, wird ersatzweise aus
 * package.json und dem Git-Verzeichnis gelesen.
 */
function load(): BuildInfo {
  const startedAt = new Date().toISOString();

  const baked = readJson(resolve(here, '../build-info.json')) ?? readJson(join(process.cwd(), 'build-info.json'));
  if (baked?.buildTime) {
    return {
      version: String(baked.version ?? '0.0.0'),
      commit: String(baked.commit ?? 'unbekannt'),
      buildTime: String(baked.buildTime),
      startedAt,
    };
  }

  const pkg =
    readJson(resolve(here, '../package.json')) ?? readJson(join(process.cwd(), 'package.json'));

  return {
    version: String(pkg?.version ?? '0.0.0'),
    commit: commitFromGit() ?? 'unbekannt',
    buildTime: 'Entwicklungsmodus',
    startedAt,
  };
}

export const buildInfo: BuildInfo = load();
