import * as THREE from 'three';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';

const BAMBU_GREEN = 0x00ae42;

/**
 * Netz aus dem Binärformat des Servers lesen (siehe server/src/lib/mesh.ts):
 * Magic "BGM1", uint32 Dreiecksanzahl, dann float32-Positionen.
 */
export function decodeMesh(buffer: ArrayBuffer): THREE.BufferGeometry {
  const view = new DataView(buffer);
  const magic = String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3));
  if (magic !== 'BGM1') throw new Error('Unerwartetes Format der 3D-Daten');

  const triangles = view.getUint32(4, true);
  if (!triangles) throw new Error('Das Modell enthält keine Geometrie');

  // Der Puffer aus fetch ist nicht garantiert 4-Byte-ausgerichtet, deshalb kopieren.
  const positions = new Float32Array(buffer.slice(8, 8 + triangles * 9 * 4));

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  geometry.center();
  return geometry;
}

/** Nur noch für die Vorschaubilder beim Upload, wo die Datei im Browser liegt. */
export function parseStl(buffer: ArrayBuffer): THREE.BufferGeometry {
  const geometry = new STLLoader().parse(buffer);
  geometry.computeVertexNormals();
  geometry.center();
  return geometry;
}

/**
 * Baut Szene, Licht und Bauplatte. Die Kamera wird so gesetzt, dass das Objekt
 * unabhängig von seiner Größe formatfüllend ist.
 */
export function buildScene(geometry: THREE.BufferGeometry, aspect: number) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x131315);

  const material = new THREE.MeshStandardMaterial({
    color: BAMBU_GREEN,
    metalness: 0.15,
    roughness: 0.55,
  });

  const mesh = new THREE.Mesh(geometry, material);
  // Modelle kommen Z-up aus dem Slicer, three.js rechnet Y-up.
  mesh.rotation.x = -Math.PI / 2;
  scene.add(mesh);

  geometry.computeBoundingSphere();
  const radius = geometry.boundingSphere?.radius || 50;

  geometry.computeBoundingBox();
  const box = geometry.boundingBox;
  const height = box ? box.max.z - box.min.z : radius * 2;

  const grid = new THREE.GridHelper(radius * 4, 16, 0x3a3a40, 0x2a2a2f);
  grid.position.y = -height / 2;
  scene.add(grid);

  scene.add(new THREE.AmbientLight(0xffffff, 0.55));

  const key = new THREE.DirectionalLight(0xffffff, 1.5);
  key.position.set(1, 1.6, 1).multiplyScalar(radius * 3);
  scene.add(key);

  const fill = new THREE.DirectionalLight(0x88aaff, 0.4);
  fill.position.set(-1.4, 0.5, -1).multiplyScalar(radius * 3);
  scene.add(fill);

  const camera = new THREE.PerspectiveCamera(38, aspect, radius / 100, radius * 40);
  const distance = radius / Math.sin((camera.fov * Math.PI) / 360) / 1.35;
  camera.position.set(distance * 0.75, distance * 0.6, distance * 0.75);
  camera.lookAt(0, 0, 0);

  return { scene, camera, mesh, material, radius };
}

/**
 * Rendert im Browser ein Vorschaubild aus einer STL. Bambu-3MFs bringen ihr
 * eigenes Bild mit — STLs nicht, und serverseitig zu rendern wäre unverhältnismäßig.
 */
export async function renderStlThumbnail(file: File, size = 512): Promise<Blob | null> {
  let renderer: THREE.WebGLRenderer | null = null;
  try {
    const geometry = parseStl(await file.arrayBuffer());
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = Math.round((size * 3) / 4);

    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1);
    renderer.setSize(canvas.width, canvas.height, false);

    const { scene, camera } = buildScene(geometry, canvas.width / canvas.height);
    renderer.render(scene, camera);

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
    geometry.dispose();
    return blob;
  } catch {
    return null;
  } finally {
    renderer?.dispose();
  }
}
