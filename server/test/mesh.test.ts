import assert from 'node:assert/strict';
import { test } from 'node:test';
import AdmZip from 'adm-zip';
import { threeMfPositions } from '../src/lib/mesh.js';

const NS =
  'xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02" ' +
  'xmlns:p="http://schemas.microsoft.com/3dmanufacturing/production/2015/06"';
const TRIANGLE =
  '<mesh><vertices><vertex x="0" y="0" z="0"/><vertex x="10" y="0" z="0"/><vertex x="0" y="10" z="0"/></vertices>' +
  '<triangles><triangle v1="0" v2="1" v3="2"/></triangles></mesh>';
const shift = (dx: number) => `1 0 0 0 1 0 0 0 1 ${dx} 0 0`;
const model = (body: string) => `<model unit="millimeter" ${NS}>${body}</model>`;

function threeMf(files: Record<string, string>): Buffer {
  const zip = new AdmZip();
  for (const [name, xml] of Object.entries(files)) zip.addFile(name, Buffer.from(xml));
  return zip.toBuffer();
}

const triangles = (buffer: Buffer) => threeMfPositions(buffer).length / 9;

test('zwei Instanzen desselben Objekts auf der Platte', () => {
  const file = threeMf({
    '3D/3dmodel.model': model(
      `<resources><object id="1" type="model">${TRIANGLE}</object></resources>` +
        `<build><item objectid="1" transform="${shift(0)}"/><item objectid="1" transform="${shift(50)}"/></build>`,
    ),
  });
  assert.equal(triangles(file), 2);
});

test('zwei Wurzelobjekte verweisen auf dieselbe ausgelagerte Teildatei (Bambu Studio)', () => {
  const file = threeMf({
    '3D/3dmodel.model': model(
      '<resources>' +
        `<object id="2" type="model"><components><component p:path="/3D/Objects/object_1.model" objectid="1"/></components></object>` +
        `<object id="3" type="model"><components><component p:path="/3D/Objects/object_1.model" objectid="1"/></components></object>` +
        `</resources><build><item objectid="2" transform="${shift(0)}"/><item objectid="3" transform="${shift(50)}"/></build>`,
    ),
    '3D/Objects/object_1.model': model(`<resources><object id="1" type="model">${TRIANGLE}</object></resources><build/>`),
  });
  assert.equal(triangles(file), 2);
});

test('Baugruppe aus zwei gleichen Bauteilen', () => {
  const file = threeMf({
    '3D/3dmodel.model': model(
      `<resources><object id="1" type="model">${TRIANGLE}</object>` +
        `<object id="2" type="model"><components><component objectid="1" transform="${shift(0)}"/>` +
        `<component objectid="1" transform="${shift(30)}"/></components></object>` +
        '</resources><build><item objectid="2"/></build>',
    ),
  });
  assert.equal(triangles(file), 2);
});

test('zyklische Komponenten enden, statt endlos zu laufen', () => {
  const file = threeMf({
    '3D/3dmodel.model': model(
      `<resources><object id="1" type="model">${TRIANGLE}<components><component objectid="2"/></components></object>` +
        '<object id="2" type="model"><components><component objectid="1"/></components></object>' +
        '</resources><build><item objectid="1"/></build>',
    ),
  });
  assert.equal(triangles(file), 1);
});

test('exponentiell auffächernde Komponenten bleiben begrenzt', () => {
  // 13 Ebenen mit je 10 Verweisen auf die nächste: ohne Obergrenze 10^12 Knoten.
  let resources = `<object id="12" type="model">${TRIANGLE}</object>`;
  for (let level = 11; level >= 0; level--) {
    const refs = Array.from({ length: 10 }, () => `<component objectid="${level + 1}"/>`).join('');
    resources += `<object id="${level}" type="model"><components>${refs}</components></object>`;
  }
  const file = threeMf({
    '3D/3dmodel.model': model(`<resources>${resources}</resources><build><item objectid="0"/></build>`),
  });

  const started = Date.now();
  const count = triangles(file);
  assert.ok(count > 0 && count <= 100_000, `begrenzte Anzahl Dreiecke (${count})`);
  assert.ok(Date.now() - started < 5_000, 'in kurzer Zeit fertig');
});
