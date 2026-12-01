import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { compareVersions, parseChangelog, unseenReleases } from '../src/lib/changelog.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const markdown = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');
const releases = parseChangelog(markdown);
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version as string;

test('das Changelog beginnt mit der aktuellen Version', () => {
  assert.ok(releases.length > 0);
  assert.equal(releases[0].version, version, 'neue Version ohne Eintrag in CHANGELOG.md');
});

test('Versionen stehen absteigend und genau einmal da', () => {
  for (let i = 1; i < releases.length; i++) {
    assert.ok(
      compareVersions(releases[i - 1].version, releases[i].version) > 0,
      `${releases[i - 1].version} muss vor ${releases[i].version} stehen`,
    );
  }
});

test('jeder Eintrag hat die vereinbarte Form', () => {
  const order = ['neu', 'geaendert', 'behoben'];
  for (const release of releases) {
    assert.ok(release.title.length > 0, `${release.version} ohne Titel`);
    assert.ok(release.groups.length > 0, `${release.version} ohne Einträge`);
    const kinds = release.groups.map((group) => group.kind);
    assert.deepEqual(kinds, [...kinds].sort((a, b) => order.indexOf(a) - order.indexOf(b)), `${release.version}: Reihenfolge Neu, Geändert, Behoben`);
    assert.equal(new Set(kinds).size, kinds.length, `${release.version}: Gruppe doppelt`);

    for (const group of release.groups) {
      assert.ok(group.items.length > 0, `${release.version}: leere Gruppe`);
      for (const item of group.items) {
        const where = `${release.version} „${item.title}“`;
        assert.ok(item.title.length <= 70, `${where}: Titel länger als 70 Zeichen`);
        assert.ok(item.text.length > 0, `${where}: ohne Erklärung`);
        assert.ok(item.text.length <= 320, `${where}: höchstens zwei kurze Sätze`);
        assert.ok(!/\*\*|^- /m.test(item.text), `${where}: keine Aufzählung, kein Fettdruck`);
        assert.ok(!/\b(du|dein\w*|dir|dich)\b/i.test(`${item.title} ${item.text}`), `${where}: ohne Du-Anrede`);
      }
    }
  }
});

test('ungesehene Versionen: alles seit dem letzten Besuch, beim ersten Mal nur die aktuelle', () => {
  const sample = parseChangelog(
    ['## 0.3.0 · 03.01.2026 · Drei', '### 🆕 Neu', '#### C', 'Text.',
     '## 0.2.0 · 02.01.2026 · Zwei', '### 🛠 Behoben', '#### B', 'Text.',
     '## 0.1.0 · 01.01.2026 · Eins', '### 🆕 Neu', '#### A', 'Text', 'über zwei Zeilen.'].join('\n'),
  );
  assert.equal(sample[2].groups[0].items[0].text, 'Text über zwei Zeilen.');
  const versions = (seen: string | null, current = '0.3.0') =>
    unseenReleases(sample, current, seen).map((release) => release.version);

  assert.deepEqual(versions(null), ['0.3.0']);
  assert.deepEqual(versions('0.1.0'), ['0.3.0', '0.2.0']);
  assert.deepEqual(versions('0.3.0'), []);
  assert.deepEqual(versions('0.1.0', '0.2.0'), ['0.2.0'], 'Einträge über der laufenden Version bleiben verborgen');
});

test('unbekannte Gruppen fallen auf', () => {
  assert.throws(() => parseChangelog('## 1.0.0 · 01.01.2026 · X\n### Sonstiges\n#### Y\nZ.'), /Unbekannte Gruppe/);
});
