import AdmZip from 'adm-zip';

/**
 * Extrahiert reine Dreiecksgeometrie aus STL- und 3MF-Dateien und liefert sie
 * in einem kompakten Binärformat an den Browser:
 *
 *   [0..3]  Magic "BGM1"
 *   [4..7]  uint32 Anzahl Dreiecke (little endian)
 *   [8..]   float32 Positionen, 9 Werte pro Dreieck
 *
 * Warum serverseitig: der 3MF-Loader von three.js unterstützt die
 * Production-Extension nicht, mit der Bambu Studio Objekte in eigene Dateien
 * unter 3D/Objects/ auslagert — solche Dateien kämen im Browser leer an.
 */

const MAGIC = 'BGM1';
/** Schutz gegen Dateien, die den Server oder den Browser umbringen würden. */
export const MAX_TRIANGLES = 4_000_000;

export function encodeMesh(positions: Float32Array): Buffer {
  const triangles = Math.floor(positions.length / 9);
  const header = Buffer.alloc(8);
  header.write(MAGIC, 0, 'ascii');
  header.writeUInt32LE(triangles, 4);
  return Buffer.concat([header, Buffer.from(positions.buffer, positions.byteOffset, triangles * 9 * 4)]);
}

// ---------- STL ----------

export function stlPositions(buffer: Buffer): Float32Array {
  if (buffer.length >= 84) {
    const triangles = buffer.readUInt32LE(80);
    if (buffer.length === 84 + triangles * 50) {
      if (triangles > MAX_TRIANGLES) throw new Error('Modell hat zu viele Dreiecke für die Vorschau');

      const positions = new Float32Array(triangles * 9);
      let out = 0;
      for (let i = 0; i < triangles; i++) {
        // 12 Byte Normale überspringen, dann 3 Vertices à 3 Floats.
        let offset = 84 + i * 50 + 12;
        for (let v = 0; v < 9; v++) {
          positions[out++] = buffer.readFloatLE(offset);
          offset += 4;
        }
      }
      return positions;
    }
  }

  return asciiStlPositions(buffer.toString('latin1'));
}

function asciiStlPositions(text: string): Float32Array {
  const values: number[] = [];
  const pattern = /vertex\s+(-?[\d.eE+-]+)\s+(-?[\d.eE+-]+)\s+(-?[\d.eE+-]+)/g;

  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    values.push(Number(match[1]), Number(match[2]), Number(match[3]));
    if (values.length > MAX_TRIANGLES * 9) break;
  }

  // Nur vollständige Dreiecke behalten.
  return new Float32Array(values.slice(0, Math.floor(values.length / 9) * 9));
}

// ---------- 3MF ----------

/** 3MF-Transformationen sind 12 Zahlen einer 4x3-Matrix in Zeilenform. */
type Matrix = number[] | null;

function parseMatrix(value: string | undefined): Matrix {
  if (!value) return null;
  const numbers = value.trim().split(/\s+/).map(Number);
  return numbers.length === 12 && numbers.every(Number.isFinite) ? numbers : null;
}

function multiply(a: Matrix, b: Matrix): Matrix {
  if (!a) return b;
  if (!b) return a;

  // Beide als 4x4 mit letzter Spalte (0,0,0,1) interpretiert; Punkte sind Zeilen.
  const out = new Array<number>(12).fill(0);
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 3; col++) {
      let sum = 0;
      for (let k = 0; k < 3; k++) sum += a[row * 3 + k] * b[k * 3 + col];
      if (row === 3) sum += b[9 + col];
      out[row * 3 + col] = sum;
    }
  }
  return out;
}

function applyMatrix(matrix: Matrix, x: number, y: number, z: number): [number, number, number] {
  if (!matrix) return [x, y, z];
  return [
    x * matrix[0] + y * matrix[3] + z * matrix[6] + matrix[9],
    x * matrix[1] + y * matrix[4] + z * matrix[7] + matrix[10],
    x * matrix[2] + y * matrix[5] + z * matrix[8] + matrix[11],
  ];
}

type ObjectDef = {
  vertices: Float64Array | null;
  triangleIndices: Int32Array | null;
  components: { objectid: string; path: string | null; matrix: Matrix }[];
};

type ModelDoc = {
  objects: Map<string, ObjectDef>;
  items: { objectid: string; path: string | null; matrix: Matrix }[];
};

function attr(tag: string, name: string): string | undefined {
  // p:path und path gleichermaßen treffen, ohne echten XML-Parser.
  const match = tag.match(new RegExp(`(?:^|\\s)(?:\\w+:)?${name}\\s*=\\s*"([^"]*)"`));
  return match?.[1];
}

function parseModelDoc(xml: string): ModelDoc {
  const objects = new Map<string, ObjectDef>();
  const items: ModelDoc['items'] = [];

  const objectPattern = /<object\b([^>]*)>([\s\S]*?)<\/object>/g;
  let objectMatch: RegExpExecArray | null;

  while ((objectMatch = objectPattern.exec(xml)) !== null) {
    const id = attr(`<object ${objectMatch[1]}`, 'id');
    if (!id) continue;

    const body = objectMatch[2];
    const def: ObjectDef = { vertices: null, triangleIndices: null, components: [] };

    const vertexBlock = body.match(/<vertices>([\s\S]*?)<\/vertices>/)?.[1];
    if (vertexBlock) {
      const coords: number[] = [];
      const vertexPattern = /<vertex\b[^>]*\/>/g;
      let vertexMatch: RegExpExecArray | null;
      while ((vertexMatch = vertexPattern.exec(vertexBlock)) !== null) {
        const tag = vertexMatch[0];
        coords.push(Number(attr(tag, 'x')), Number(attr(tag, 'y')), Number(attr(tag, 'z')));
      }
      def.vertices = Float64Array.from(coords);
    }

    const triangleBlock = body.match(/<triangles>([\s\S]*?)<\/triangles>/)?.[1];
    if (triangleBlock) {
      const indices: number[] = [];
      const trianglePattern = /<triangle\b[^>]*\/>/g;
      let triangleMatch: RegExpExecArray | null;
      while ((triangleMatch = trianglePattern.exec(triangleBlock)) !== null) {
        const tag = triangleMatch[0];
        indices.push(Number(attr(tag, 'v1')), Number(attr(tag, 'v2')), Number(attr(tag, 'v3')));
      }
      def.triangleIndices = Int32Array.from(indices);
    }

    for (const tag of body.match(/<component\b[^>]*\/?>/g) ?? []) {
      const objectid = attr(tag, 'objectid');
      if (!objectid) continue;
      def.components.push({
        objectid,
        path: attr(tag, 'path') ?? null,
        matrix: parseMatrix(attr(tag, 'transform')),
      });
    }

    objects.set(id, def);
  }

  const buildBlock = xml.match(/<build\b[^>]*>([\s\S]*?)<\/build>/)?.[1];
  for (const tag of buildBlock?.match(/<item\b[^>]*\/?>/g) ?? []) {
    const objectid = attr(tag, 'objectid');
    if (!objectid) continue;
    items.push({
      objectid,
      path: attr(tag, 'path') ?? null,
      matrix: parseMatrix(attr(tag, 'transform')),
    });
  }

  return { objects, items };
}

const ROOT_PATH = '/3D/3dmodel.model';

function normalizePath(path: string | null): string {
  if (!path) return ROOT_PATH;
  return path.startsWith('/') ? path : `/${path}`;
}

/** Tiefer schachtelt kein Slicer — was darüber liegt, ist kaputt oder böswillig. */
const MAX_DEPTH = 12;
/** Obergrenze besuchter Objekte, damit sich Komponenten nicht exponentiell auffächern. */
const MAX_NODES = 100_000;

export function threeMfPositions(buffer: Buffer): Float32Array {
  const zip = new AdmZip(buffer);

  // Alle Modelldateien einlesen: die Wurzeldatei und die von der
  // Production-Extension ausgelagerten Objekte unter 3D/Objects/.
  const docs = new Map<string, ModelDoc>();
  for (const entry of zip.getEntries()) {
    const name = `/${entry.entryName.replace(/\\/g, '/').replace(/^\/+/, '')}`;
    if (!/\.model$/i.test(name)) continue;
    docs.set(name, parseModelDoc(entry.getData().toString('utf8')));
  }

  if (!docs.size) throw new Error('Die 3MF enthält keine Modelldaten');

  const out: number[] = [];
  // Objekte, die gerade aufgelöst werden — nur als Schutz vor Zyklen. Schon
  // gezeigte Objekte werden bewusst nicht gemerkt: Dieselbe Geometrie darf
  // mehrfach erscheinen, als weitere Instanz auf der Platte oder als
  // wiederholtes Bauteil einer Baugruppe.
  const chain = new Set<string>();
  let nodes = 0;

  function emit(path: string, objectid: string, matrix: Matrix, depth: number): void {
    if (depth > MAX_DEPTH || ++nodes > MAX_NODES || out.length / 9 >= MAX_TRIANGLES) return;

    const docPath = docs.has(path) ? path : ROOT_PATH;
    const object = docs.get(docPath)?.objects.get(objectid);
    if (!object) return;

    const key = `${docPath}#${objectid}`;
    if (chain.has(key)) return;

    chain.add(key);
    for (const component of object.components) {
      emit(
        normalizePath(component.path ?? docPath),
        component.objectid,
        multiply(component.matrix, matrix),
        depth + 1,
      );
    }
    chain.delete(key);

    const { vertices, triangleIndices } = object;
    if (!vertices || !triangleIndices) return;

    for (let i = 0; i + 2 < triangleIndices.length; i += 3) {
      if (out.length / 9 >= MAX_TRIANGLES) return;

      for (let corner = 0; corner < 3; corner++) {
        const base = triangleIndices[i + corner] * 3;
        const [x, y, z] = applyMatrix(
          matrix,
          vertices[base],
          vertices[base + 1],
          vertices[base + 2],
        );
        out.push(x, y, z);
      }
    }
  }

  let emitted = false;
  for (const [path, doc] of docs) {
    for (const item of doc.items) {
      emit(normalizePath(item.path ?? path), item.objectid, item.matrix, 0);
      emitted = true;
    }
  }

  // Manche Werkzeuge schreiben keinen <build>-Block — dann alles zeigen,
  // was Dreiecke hat, statt gar nichts.
  if (!emitted || !out.length) {
    for (const [path, doc] of docs) {
      for (const [objectid, object] of doc.objects) {
        if (object.triangleIndices?.length) emit(path, objectid, null, 0);
      }
    }
  }

  if (!out.length) throw new Error('In der 3MF wurde keine Geometrie gefunden');
  return Float32Array.from(out);
}

export function extractMesh(kind: string, buffer: Buffer): Buffer {
  if (kind === 'stl') return encodeMesh(stlPositions(buffer));
  if (kind === '3mf') return encodeMesh(threeMfPositions(buffer));
  throw new Error('Für diesen Dateityp gibt es keine 3D-Vorschau');
}
