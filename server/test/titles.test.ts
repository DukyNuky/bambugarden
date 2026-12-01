import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

// config.ts legt Verzeichnisse und Datenbank schon beim Import an.
const dataDir = mkdtempSync(join(tmpdir(), 'bambugarden-test-'));
process.env.DATA_DIR = dataDir;

const { db } = await import('../src/db/index.js');
const { tidyArchivedTitles, tidyTaskTitle } = await import('../src/lib/library.js');

after(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

test('Titel aus Druckaufträgen werden lesbar', () => {
  assert.equal(tidyTaskTitle('Würfel + Würfel + Würfel + Würfel'), 'Würfel');
  assert.equal(tidyTaskTitle('magazinhalter3.glb'), 'magazinhalter3');
  assert.equal(tidyTaskTitle('Mundstueck-Case Deckel.stl + Mundstueck-Case Unterteil'), 'Mundstueck-Case Deckel + Unterteil');
  assert.equal(
    tidyTaskTitle('Mundstueck-Case Unterteil Joris.stl + Mundstueck-Case Unterteil Matheo'),
    'Mundstueck-Case Unterteil Joris + Matheo',
  );
  assert.equal(tidyTaskTitle('frostmourne-halter-griff.stl + frostmourne-halter-klinge'), 'frostmourne-halter-griff + frostmourne-halter-klinge');
  assert.equal(tidyTaskTitle('Case + Case Deckel'), 'Case + Deckel');
  assert.equal(tidyTaskTitle('Skadis Top Shelf'), 'Skadis Top Shelf');
  assert.equal(tidyTaskTitle('Version 1.2 Halter'), 'Version 1.2 Halter', 'Punkte im Namen bleiben');
});

test('nur Titel, die noch wie der Druckauftrag heißen, werden nachträglich geglättet', () => {
  const model = (title: string) =>
    Number(db.prepare('INSERT INTO models (title) VALUES (?)').run(title).lastInsertRowid);
  const print = (modelId: number, task: string) =>
    db.prepare("INSERT INTO prints (task_name, model_id, status) VALUES (?, ?, 'finished')").run(task, modelId);
  const title = (id: number) => (db.prepare('SELECT title FROM models WHERE id = ?').get(id) as { title: string }).title;

  const auto = model('Würfel + Würfel');
  print(auto, 'Würfel + Würfel');
  const renamed = model('Zusammenbau + Zusammenbau');
  print(renamed, 'Platte 1');
  const unlinked = model('Teil.stl + Teil');

  assert.equal(tidyArchivedTitles(), 1);
  assert.equal(title(auto), 'Würfel');
  assert.equal(title(renamed), 'Zusammenbau + Zusammenbau', 'von Hand vergeben, bleibt');
  assert.equal(title(unlinked), 'Teil.stl + Teil', 'ohne Druck kein Auftragsname');
  assert.equal(tidyArchivedTitles(), 0, 'ein zweiter Lauf ändert nichts');
});
