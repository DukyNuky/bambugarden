import AdmZip from 'adm-zip';

export type BoundingBox = { x: number; y: number; z: number };

export type StlMeta = {
  format: 'binary' | 'ascii';
  triangles: number;
  bbox?: BoundingBox;
};

export type FilamentInfo = {
  id: string;
  type: string;
  color: string;
  usedM: number;
  usedG: number;
};

export type ThreeMfPlate = {
  index: number;
  /** Geschätzte Druckzeit in Sekunden. */
  prediction?: number;
  /** Geschätztes Filament-Gewicht in Gramm. */
  weight?: number;
  printerModel?: string;
  nozzle?: string;
  objects: string[];
  filaments: FilamentInfo[];
};

/** Was Bambu Studio aus MakerWorld in die 3MF schreibt. */
export type MakerworldMeta = {
  /** Kennung des Designs — gleich für alle Profile und Fassungen eines Modells. */
  designModelId?: string;
  /** Kennung des Druckprofils. */
  profileId?: string;
  profileTitle?: string;
  title?: string;
  designer?: string;
  license?: string;
};

export type ThreeMfMeta = {
  plates: ThreeMfPlate[];
  layerHeight?: number;
  filamentTypes?: string[];
  printerModel?: string;
  /** Gesamte geschätzte Druckzeit über alle Platten, in Sekunden. */
  totalPrediction?: number;
  totalWeight?: number;
  /** Ob im Archiv ein eingebettetes Vorschaubild gefunden wurde. */
  hasThumbnail: boolean;
  /** null: geprüft, aber keine MakerWorld-Datei. */
  makerworld?: MakerworldMeta | null;
};

/**
 * Bounding-Box aus einer binären STL. ASCII-STLs werden nur grob gezählt,
 * weil sie in der Praxis kaum vorkommen und das Parsen teuer ist.
 */
export function parseStl(buffer: Buffer): StlMeta {
  if (buffer.length >= 84) {
    const triangles = buffer.readUInt32LE(80);
    if (buffer.length === 84 + triangles * 50) {
      let minX = Infinity;
      let minY = Infinity;
      let minZ = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      let maxZ = -Infinity;

      for (let i = 0; i < triangles; i++) {
        // 12 Byte Normale überspringen, dann 3 Vertices à 3 Floats.
        const base = 84 + i * 50 + 12;
        for (let v = 0; v < 3; v++) {
          const o = base + v * 12;
          const x = buffer.readFloatLE(o);
          const y = buffer.readFloatLE(o + 4);
          const z = buffer.readFloatLE(o + 8);
          if (x < minX) minX = x;
          if (y < minY) minY = y;
          if (z < minZ) minZ = z;
          if (x > maxX) maxX = x;
          if (y > maxY) maxY = y;
          if (z > maxZ) maxZ = z;
        }
      }

      const bbox =
        triangles > 0
          ? {
              x: round(maxX - minX),
              y: round(maxY - minY),
              z: round(maxZ - minZ),
            }
          : undefined;

      return { format: 'binary', triangles, bbox };
    }
  }

  const text = buffer.subarray(0, Math.min(buffer.length, 2_000_000)).toString('latin1');
  const facets = text.match(/facet\s+normal/gi)?.length ?? 0;
  return { format: 'ascii', triangles: facets };
}

function round(value: number): number {
  return Number.isFinite(value) ? Math.round(value * 100) / 100 : 0;
}

/** Alle `key="..."`-Paare eines XML-Tags einsammeln. */
function attrs(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const match of tag.matchAll(/(\w[\w-]*)\s*=\s*"([^"]*)"/g)) {
    out[match[1]] = match[2];
  }
  return out;
}

/**
 * Bambu-3MFs sind ZIP-Archive mit `Metadata/slice_info.config` (Druckzeit,
 * Filament) und `Metadata/plate_*.png` als Vorschaubild. Nicht geslicte 3MFs
 * (z.B. direkt von MakerWorld) enthalten das nicht — dann bleiben die Felder leer.
 */
export function parseThreeMf(buffer: Buffer): { meta: ThreeMfMeta; thumbnail?: Buffer } {
  const meta: ThreeMfMeta = { plates: [], hasThumbnail: false };

  let zip: AdmZip;
  try {
    zip = new AdmZip(buffer);
  } catch {
    return { meta };
  }

  const entries = zip.getEntries();
  const byName = new Map(entries.map((e) => [e.entryName.replace(/\\/g, '/'), e]));

  const sliceInfo = byName.get('Metadata/slice_info.config');
  if (sliceInfo) {
    const xml = sliceInfo.getData().toString('utf8');

    for (const plateXml of xml.match(/<plate>[\s\S]*?<\/plate>/g) ?? []) {
      const plate: ThreeMfPlate = { index: 0, objects: [], filaments: [] };

      for (const tag of plateXml.match(/<metadata\b[^>]*\/?>/g) ?? []) {
        const { key, value } = attrs(tag);
        if (!key) continue;
        if (key === 'index') plate.index = Number(value) || 0;
        else if (key === 'prediction') plate.prediction = Number(value) || undefined;
        else if (key === 'weight') plate.weight = Number(value) || undefined;
        else if (key === 'printer_model_id') plate.printerModel = value;
        else if (key === 'nozzle_diameters') plate.nozzle = value;
      }

      for (const tag of plateXml.match(/<object\b[^>]*\/?>/g) ?? []) {
        const name = attrs(tag).name;
        if (name) plate.objects.push(name);
      }

      for (const tag of plateXml.match(/<filament\b[^>]*\/?>/g) ?? []) {
        const a = attrs(tag);
        plate.filaments.push({
          id: a.id ?? '',
          type: a.type ?? '',
          color: a.color ?? '',
          usedM: Number(a.used_m) || 0,
          usedG: Number(a.used_g) || 0,
        });
      }

      meta.plates.push(plate);
    }

    const predictions = meta.plates.map((p) => p.prediction ?? 0);
    const weights = meta.plates.map((p) => p.weight ?? 0);
    if (predictions.some((v) => v > 0)) meta.totalPrediction = sum(predictions);
    if (weights.some((v) => v > 0)) meta.totalWeight = round(sum(weights));
    meta.printerModel = meta.plates.find((p) => p.printerModel)?.printerModel;
  }

  const settings = byName.get('Metadata/project_settings.config');
  if (settings) {
    try {
      const json = JSON.parse(settings.getData().toString('utf8')) as Record<string, unknown>;
      const layerHeight = Number(first(json.layer_height));
      if (Number.isFinite(layerHeight) && layerHeight > 0) meta.layerHeight = layerHeight;

      const types = json.filament_type;
      if (Array.isArray(types)) meta.filamentTypes = [...new Set(types.map(String))];

      const printer = first(json.printer_model);
      if (typeof printer === 'string' && printer) meta.printerModel = printer;
    } catch {
      // Slicer-Settings sind optional — kaputtes JSON darf den Upload nicht kippen.
    }
  }

  meta.makerworld = makerworldMeta(rootModelEntry(zip));

  // Größtes Platten-PNG als Vorschaubild; die "_small"-Varianten sind zu klein.
  const thumbEntry = entries
    .filter((e) => /^Metadata\/(plate_\d+|thumbnail|top_\d+)\.png$/i.test(e.entryName))
    .filter((e) => !/_small\./i.test(e.entryName))
    .sort((a, b) => b.header.size - a.header.size)[0];

  let thumbnail: Buffer | undefined;
  if (thumbEntry) {
    thumbnail = thumbEntry.getData();
    meta.hasThumbnail = thumbnail.length > 0;
  }

  return { meta, thumbnail };
}

export function rootModelEntry(zip: AdmZip): AdmZip.IZipEntry | undefined {
  return zip
    .getEntries()
    .find((entry) => entry.entryName.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase() === '3d/3dmodel.model');
}

const MAKERWORLD_FIELDS: Record<string, keyof MakerworldMeta> = {
  DesignModelId: 'designModelId',
  DesignProfileId: 'profileId',
  ProfileTitle: 'profileTitle',
  Title: 'title',
  Designer: 'designer',
  License: 'license',
};

/** Größere Modelldateien werden für den Steckbrief nicht entpackt. */
const MAX_MODEL_XML_BYTES = 256 * 1024 * 1024;

/**
 * MakerWorld-Steckbrief aus `3D/3dmodel.model`. Bambu Studio schreibt diese
 * Angaben mal vor, mal hinter die Meshes — bei großen Modellen ans Ende von
 * vielen Megabyte XML. Deshalb wird der ganze Puffer nach `<metadata ` durchsucht,
 * dekodiert werden aber nur die Fundstellen.
 */
export function makerworldMeta(entry: AdmZip.IZipEntry | undefined): MakerworldMeta | null {
  if (!entry || entry.header.size > MAX_MODEL_XML_BYTES) return null;

  const xml = entry.getData();
  const marker = Buffer.from('<metadata ');
  const found: MakerworldMeta = {};

  for (let at = xml.indexOf(marker); at !== -1; at = xml.indexOf(marker, at + marker.length)) {
    const tag = /^<metadata\b([^>]*)>([^<]*)<\/metadata>/.exec(
      xml.toString('utf8', at, Math.min(xml.length, at + 4096)),
    );
    const field = tag ? MAKERWORLD_FIELDS[/\bname="([^"]*)"/.exec(tag[1])?.[1] ?? ''] : undefined;
    if (!tag || !field || found[field]) continue;

    const value = decodeXml(tag[2]).trim().slice(0, 300);
    if (value) found[field] = value;
  }

  return found.designModelId || found.profileId ? found : null;
}

function decodeXml(value: string): string {
  const char = (code: number) => (code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '');
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => char(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => char(Number(dec)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function first(value: unknown): unknown {
  return Array.isArray(value) ? value[0] : value;
}

function sum(values: number[]): number {
  return values.reduce((acc, v) => acc + v, 0);
}

export function detectKind(filename: string): 'stl' | '3mf' | 'gcode' | 'image' | 'other' {
  const ext = filename.toLowerCase().split('.').pop() ?? '';
  if (ext === 'stl') return 'stl';
  if (ext === '3mf') return '3mf';
  if (ext === 'gcode' || ext === 'bgcode') return 'gcode';
  if (['png', 'jpg', 'jpeg', 'webp', 'gif'].includes(ext)) return 'image';
  return 'other';
}
