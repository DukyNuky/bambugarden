import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SdFile } from '../src/printer/ftps.js';
import { forgetSdListing, sdListing } from '../src/printer/sdListing.js';

const access = { host: '192.168.0.50', code: '12345678' };
const file: SdFile = { path: '/cache/Teil.3mf', name: 'Teil.3mf', dir: '/cache', size: 10, date: 'Nov 30 12:00', kind: '3mf' };

/** Eine langsame Karte wie beim P1P, nur schneller. */
function slowCard(delayMs: number, result: SdFile[] | Error) {
  let calls = 0;
  const list = () => {
    calls += 1;
    return new Promise<SdFile[]>((resolve, reject) =>
      setTimeout(() => (result instanceof Error ? reject(result) : resolve(result)), delayMs),
    );
  };
  return { list, calls: () => calls };
}

test('langsame Liste: erst „lädt noch“, beim Nachfragen die Dateien', async () => {
  const card = slowCard(60, [file]);
  const first = await sdListing(1, access, { list: card.list, waitMs: 5 });
  assert.deepEqual(first, { files: [], at: null, loading: true, error: null });

  const second = await sdListing(1, access, { list: card.list, waitMs: 1_000 });
  assert.equal(second.loading, false);
  assert.deepEqual(second.files, [file]);
  assert.equal(card.calls(), 1, 'Nachfragen startet keine zweite Auflistung');
});

test('gespeicherte Liste kommt sofort, „neu laden“ liest frisch', async () => {
  const card = slowCard(5, [file]);
  await sdListing(2, access, { list: card.list, waitMs: 1_000 });
  const cached = await sdListing(2, access, { list: card.list, waitMs: 1_000 });
  assert.equal(card.calls(), 1);
  assert.deepEqual(cached.files, [file]);

  await sdListing(2, access, { list: card.list, waitMs: 1_000, refresh: true });
  assert.equal(card.calls(), 2);
});

test('Fehler kommt an, neue Zugangsdaten verwerfen ihn', async () => {
  const broken = slowCard(5, new Error('Login abgelehnt'));
  const failed = await sdListing(3, access, { list: broken.list, waitMs: 1_000 });
  assert.deepEqual(failed, { files: [], at: null, loading: false, error: 'Login abgelehnt' });

  forgetSdListing(3);
  const fixed = slowCard(5, [file]);
  const ok = await sdListing(3, access, { list: fixed.list, waitMs: 1_000 });
  assert.deepEqual(ok.files, [file]);
  assert.equal(ok.error, null);
});
