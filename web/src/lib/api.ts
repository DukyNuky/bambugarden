export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  // Content-Type nur setzen, wenn wirklich ein JSON-Body mitgeht: Fastify
  // beantwortet "application/json" mit leerem Body mit 400.
  const isJsonBody = typeof init?.body === 'string';

  const response = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: isJsonBody
      ? { 'Content-Type': 'application/json', ...init?.headers }
      : init?.headers,
  });

  const text = await response.text();
  let data: { error?: string } | null = null;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    // Kein JSON — meist die Fehlerseite eines Reverse-Proxys, etwa bei Zeitüberschreitung.
    data = null;
  }

  if (!response.ok) {
    throw new ApiError(data?.error ?? statusMessage(response.status), response.status);
  }
  if (data === null) throw new ApiError('Unerwartete Antwort vom Server', response.status);
  return data as T;
}

function statusMessage(status: number): string {
  if (status === 504) return 'Zeitüberschreitung: Der Server hat zu lange gebraucht (HTTP 504)';
  if (status === 502 || status === 503) return `Server gerade nicht erreichbar (HTTP ${status})`;
  return `Fehler ${status}`;
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, body?: unknown) =>
    request<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) }),
  patch: <T>(path: string, body: unknown) =>
    request<T>(path, { method: 'PATCH', body: JSON.stringify(body) }),
  del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
  upload: <T>(path: string, form: FormData) => request<T>(path, { method: 'POST', body: form }),
};

// ---------- Typen ----------

export type VersionInfo = {
  version: string;
  commit: string;
  buildTime: string;
  startedAt: string;
  uptimeSeconds: number;
};

export type User = {
  id: number;
  username: string;
  display_name: string;
  role: 'admin' | 'user';
};

export type Collection = {
  id: number;
  name: string;
  color: string;
  count: number;
  created_by: number | null;
  created_at: string;
};

export type ModelSummary = {
  id: number;
  title: string;
  description: string;
  source_url: string | null;
  designer: string | null;
  license: string | null;
  thumb: string | null;
  created_at: string;
  updated_at: string;
  created_by: number | null;
  created_by_name: string | null;
  is_favorite: number;
  file_count: number;
  print_ready: number;
  print_count: number;
  open_file_id: number | null;
  tags: string[];
  /** Sammlungen, in denen das Model liegt. */
  collection_ids: number[];
  /** 1, wenn eine Datei oder der Link von MakerWorld stammt. */
  from_makerworld: number;
};

export type StoredFileMeta = {
  triangles?: number;
  bbox?: { x: number; y: number; z: number };
  totalPrediction?: number;
  totalWeight?: number;
  layerHeight?: number;
  filamentTypes?: string[];
  printerModel?: string;
  plates?: { index: number; prediction?: number; weight?: number; objects: string[] }[];
  /** Steckbrief aus der 3MF, wenn sie von MakerWorld stammt. */
  makerworld?: {
    designModelId?: string;
    profileId?: string;
    profileTitle?: string;
    title?: string;
    designer?: string;
    license?: string;
  } | null;
};

export type StoredFile = {
  id: number;
  model_id: number;
  orig_name: string;
  kind: 'stl' | '3mf' | 'gcode' | 'image' | 'other';
  size: number;
  thumb: string | null;
  meta: StoredFileMeta;
  created_at: string;
};

export type PrintRecord = {
  id: number;
  printer_id: number | null;
  printer_name: string | null;
  task_name: string;
  gcode_file: string | null;
  model_id: number | null;
  model_title: string | null;
  model_thumb: string | null;
  file_id: number | null;
  file_name?: string | null;
  printer_has_sd?: number;
  status: 'running' | 'finished' | 'failed' | 'cancelled';
  started_at: string;
  finished_at: string | null;
  duration_s: number | null;
  layers_total: number | null;
  /** Aus der Bambu-Cloud nachgetragen; null, solange nichts zugeordnet wurde. */
  weight_g: number | null;
  /** Gewicht wie in der Statistik: Cloud-Wert, sonst Slicer-Angabe der Datei. */
  filament_g: number | null;
};

export type SdFile = {
  path: string;
  name: string;
  dir: string;
  size: number;
  date: string;
  kind: '3mf' | 'gcode';
  inLibrary: boolean;
};

export type WishItem = {
  id: number;
  url: string;
  title: string;
  image_url: string | null;
  designer: string | null;
  notes: string;
  status: 'open' | 'planned' | 'printed' | 'rejected';
  model_id: number | null;
  model_title: string | null;
  created_by: number | null;
  created_by_name: string | null;
  created_at: string;
  votes: number;
  voted: number;
};

export type AmsTray = {
  id: string;
  type: string;
  color: string;
  remain: number;
  active: boolean;
};

export type AmsUnit = {
  id: string;
  humidity: number | null;
  temp: number | null;
  trays: AmsTray[];
};

export type ExternalSpool = {
  type: string;
  color: string;
  active: boolean;
};

export type PrinterStatus = {
  online: boolean;
  state: string;
  progress: number;
  remainingMinutes: number;
  layer: number;
  totalLayers: number;
  taskName: string;
  gcodeFile: string;
  nozzleTemp: number;
  nozzleTarget: number;
  bedTemp: number;
  bedTarget: number;
  chamberTemp: number | null;
  fanSpeed: number;
  speedLevel: number;
  lightOn: boolean;
  wifiSignal: string;
  errorCode: number;
  ams: AmsTray[];
  amsUnits?: AmsUnit[];
  externalSpool?: ExternalSpool | null;
  updatedAt: string;
};

export type Printer = {
  id: number;
  name: string;
  model: string;
  mode: 'lan' | 'cloud';
  host: string | null;
  serial: string;
  cloud_region: 'eu' | 'cn';
  cloud_email: string | null;
  enabled: boolean;
  has_credentials: boolean;
  has_sd_access?: boolean;
  status: PrinterStatus | null;
  lastError: string | null;
};

export type Stats = {
  totals: {
    models: number;
    files: number;
    bytes: number;
    wishes_open: number;
    wishes_total: number;
    prints_finished: number;
    prints_failed: number;
    prints_running: number;
    print_seconds: number;
    filament_grams: number;
    layers: number;
    longest_print_s: number;
    first_print_at: string | null;
  };
  byMonth: { month: string; total: number; finished: number; failed: number; seconds: number }[];
  topModels: { id: number; title: string; thumb: string | null; prints: number; seconds: number }[];
  byPrinter: { id: number; name: string; total: number; finished: number; failed: number; seconds: number }[];
  byUser: { name: string; models: number; wishes: number }[];
  topTags: { name: string; count: number }[];
};
