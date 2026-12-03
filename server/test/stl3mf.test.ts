import assert from 'node:assert/strict';
import { test } from 'node:test';
import AdmZip from 'adm-zip';
import { stlPositions, stlToThreeMf, threeMfPositions } from '../src/lib/mesh.js';

const ASCII_STL = `solid exported
facet normal 0 0 1
 outer loop
  vertex 0 0 0
  vertex 10 0 0
  vertex 0 10 0
 endloop
endfacet
facet normal 0 0 1
 outer loop
  vertex 10 0 0
  vertex 10 10 0
  vertex 0 10 3.3306690738754696e-15
 endloop
endfacet
endsolid exported
`;

test('STL wird als 3MF mit derselben Geometrie verpackt', () => {
  const stl = Buffer.from(ASCII_STL);
  const file = stlToThreeMf(stl, 'Haken <1> & "Sattel"');
  assert.deepEqual(Array.from(threeMfPositions(file)), Array.from(stlPositions(stl)));

  const zip = new AdmZip(file);
  assert.ok(zip.getEntry('[Content_Types].xml'));
  assert.ok(zip.getEntry('_rels/.rels'));
  const model = zip.readAsText('3D/3dmodel.model');
  // Gemeinsame Ecken nur einmal: 2 Dreiecke, 5 Eckpunkte.
  assert.equal(model.match(/<vertex /g)?.length, 5);
  assert.match(model, /name="Haken &lt;1&gt; &amp; &quot;Sattel&quot;"/);
});

test('leere STL wird abgelehnt', () => {
  assert.throws(() => stlToThreeMf(Buffer.from('solid leer\nendsolid leer\n'), 'leer'));
});
