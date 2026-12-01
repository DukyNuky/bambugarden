import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

export type ChangeKind = 'neu' | 'geaendert' | 'behoben';

export type ChangeItem = { title: string; text: string };

export type ChangeGroup = { kind: ChangeKind; items: ChangeItem[] };

export type Release = {
  version: string;
  /** Wie im Changelog geschrieben, etwa „01.12.2026“. */
  date: string;
  title: string;
  groups: ChangeGroup[];
};

/** Gruppen in dieser Reihenfolge, jeweils mit ihrer Überschrift im Changelog. */
export const GROUP_HEADINGS: Record<ChangeKind, string> = {
  neu: '🆕 Neu',
  geaendert: '⚙️ Geändert',
  behoben: '🛠 Behoben',
};

const RELEASE_LINE = /^## (\d+\.\d+\.\d+) · (\d{2}\.\d{2}\.\d{4}) · (.+)$/;

function groupKind(heading: string): ChangeKind | null {
  const entry = Object.entries(GROUP_HEADINGS).find(([, label]) => label === heading);
  return entry ? (entry[0] as ChangeKind) : null;
}

/**
 * CHANGELOG.md lesen. Erwartet wird genau diese Form:
 *
 *   ## 0.13.0 · 01.12.2026 · Titel
 *   ### 🆕 Neu
 *   #### Was es gibt
 *   Ein bis zwei Sätze.
 *
 * Alles vor dem ersten Release (Überschrift, Einleitung) wird übergangen.
 */
export function parseChangelog(markdown: string): Release[] {
  const releases: Release[] = [];
  let release: Release | null = null;
  let group: ChangeGroup | null = null;
  let item: ChangeItem | null = null;

  const finishItem = () => {
    if (item) item.text = item.text.trim();
    item = null;
  };

  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trim();

    const head = RELEASE_LINE.exec(line);
    if (head) {
      finishItem();
      release = { version: head[1], date: head[2], title: head[3].trim(), groups: [] };
      releases.push(release);
      group = null;
      continue;
    }
    if (!release) continue;

    if (line.startsWith('#### ')) {
      finishItem();
      if (!group) throw new Error(`Eintrag ohne Gruppe in ${release.version}: ${line}`);
      item = { title: line.slice(5).trim(), text: '' };
      group.items.push(item);
      continue;
    }
    if (line.startsWith('### ')) {
      finishItem();
      const kind = groupKind(line.slice(4).trim());
      if (!kind) throw new Error(`Unbekannte Gruppe in ${release.version}: ${line}`);
      group = { kind, items: [] };
      release.groups.push(group);
      continue;
    }
    if (line.startsWith('#')) {
      throw new Error(`Unerwartete Überschrift in ${release.version}: ${line}`);
    }
    if (line && item) {
      item.text = item.text ? `${item.text} ${line}` : line;
    }
  }
  finishItem();
  return releases;
}

/** Vergleicht „0.12.1“ mit „0.13.0“: negativ, wenn a älter ist. */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((part) => Number(part) || 0);
  const pb = b.split('.').map((part) => Number(part) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/**
 * Was jemand noch nicht gesehen hat: alle Releases nach `seen` bis einschließlich
 * `current`. Wer noch nie etwas gesehen hat, bekommt nur das aktuelle Release —
 * sonst stünde beim ersten Besuch die ganze Geschichte da.
 */
export function unseenReleases(releases: Release[], current: string, seen: string | null): Release[] {
  const upToCurrent = releases.filter((release) => compareVersions(release.version, current) <= 0);
  if (!seen) return upToCurrent.filter((release) => release.version === current);
  return upToCurrent.filter((release) => compareVersions(release.version, seen) > 0);
}

/** Im Image liegt CHANGELOG.md neben dist/, im Entwicklungsbetrieb im Repo-Wurzelverzeichnis. */
function changelogPath(): string | null {
  const candidates = [
    process.env.CHANGELOG_PATH,
    resolve(here, '../CHANGELOG.md'),
    resolve(here, '../../CHANGELOG.md'),
    resolve(here, '../../../CHANGELOG.md'),
    join(process.cwd(), 'CHANGELOG.md'),
  ];
  return candidates.find((path): path is string => Boolean(path && existsSync(path))) ?? null;
}

let cached: Release[] | null = null;

export function loadChangelog(): Release[] {
  if (cached) return cached;
  const path = changelogPath();
  cached = path ? parseChangelog(readFileSync(path, 'utf8')) : [];
  return cached;
}
