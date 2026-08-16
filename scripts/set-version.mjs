/**
 * Hebt die Version an allen Stellen gleichzeitig an:
 *
 *   npm run set-version 0.6.0
 *
 * Die Nummer steht in den drei package.json, im Image-Tag der Compose-Datei
 * und in deren Labels. Läuft sie auseinander, zeigt Portainer eine andere
 * Version an als die Anwendung selbst — deshalb nur über dieses Skript ändern.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const target = process.argv[2];

if (!target || !/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(target)) {
  console.error('Aufruf: npm run set-version <x.y.z>');
  process.exit(1);
}

const SEMVER = String.raw`\d+\.\d+\.\d+(?:-[\w.]+)?`;
// Nur das erste "version"-Feld ersetzen — darunter stehen die Abhängigkeiten.
const PACKAGE_VERSION = [[/("version":\s*")[^"]+(")/, `$1${target}$2`]];

const FILES = [
  ['package.json', PACKAGE_VERSION],
  ['server/package.json', PACKAGE_VERSION],
  ['web/package.json', PACKAGE_VERSION],
  [
    'docker-compose.yml',
    [
      [new RegExp(`(IMAGE_NAME:-bambugarden:)${SEMVER}`), `$1${target}`],
      [new RegExp(`(org\\.opencontainers\\.image\\.version:\\s*")${SEMVER}(")`), `$1${target}$2`],
    ],
  ],
  ['.env.example', [[new RegExp(`(IMAGE_NAME=bambugarden:)${SEMVER}`), `$1${target}`]]],
];

const changed = [];

for (const [relative, replacements] of FILES) {
  const path = join(root, relative);
  const before = readFileSync(path, 'utf8');
  let after = before;

  for (const [pattern, replacement] of replacements) {
    const next = after.replace(pattern, replacement);
    // Kein Treffer heißt: die Stelle wurde umbenannt. Lieber abbrechen als eine
    // Datei mit der alten Version stehen zu lassen.
    if (next === after && !pattern.test(after)) {
      console.error(`Kein Treffer für ${pattern} in ${relative} — bitte von Hand prüfen.`);
      process.exit(1);
    }
    after = next;
  }

  if (after !== before) {
    writeFileSync(path, after);
    changed.push(relative);
  }
}

console.log(
  changed.length > 0
    ? `Version ${target} gesetzt in:\n  ${changed.join('\n  ')}`
    : `Version steht bereits überall auf ${target}.`,
);
