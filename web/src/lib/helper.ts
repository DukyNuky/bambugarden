import { useEffect, useSyncExternalStore } from 'react';
import { api } from './api';

/**
 * Der Bambu-Studio-Helfer läuft auf dem Rechner des Benutzers und lauscht nur
 * auf dem Loopback. Für die Oberfläche ist er damit ein ganz normaler
 * HTTP-Dienst — nur eben einer, den es oft gar nicht gibt.
 */
export const HELPER_URL = 'http://127.0.0.1:8477';

export type HelperInfo = {
  version: string;
  studio: string | null;
  studioFound: boolean;
};

export type HelperState = {
  status: 'unknown' | 'checking' | 'present' | 'absent';
  info: HelperInfo | null;
};

export type HelperMeta = {
  version: string;
  available: boolean;
  origin: string;
  publicUrlSet: boolean;
  installUrl: string;
};

// ---------- Zustand

let state: HelperState = { status: 'unknown', info: null };
const listeners = new Set<() => void>();

function setState(next: HelperState): void {
  state = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Läuft ein Helfer auf diesem Rechner? */
export async function probeHelper(): Promise<HelperInfo | null> {
  setState({ ...state, status: 'checking' });

  try {
    const response = await fetch(`${HELPER_URL}/ping`, {
      // Der Helfer kennt keine Cookies und soll auch keine bekommen.
      credentials: 'omit',
      cache: 'no-store',
      signal: AbortSignal.timeout(2000),
    });
    if (!response.ok) throw new Error('Helfer antwortet nicht wie erwartet');

    const data = (await response.json()) as HelperInfo & { app?: string };
    if (data.app !== 'bambugarden-helper') throw new Error('Fremder Dienst auf dem Helfer-Port');

    const info: HelperInfo = {
      version: data.version,
      studio: data.studio ?? null,
      studioFound: Boolean(data.studioFound),
    };
    setState({ status: 'present', info });
    return info;
  } catch {
    // Nicht installiert, nicht gestartet, oder der Browser lässt die Anfrage
    // an 127.0.0.1 nicht zu — für die Oberfläche läuft das aufs Gleiche hinaus.
    setState({ status: 'absent', info: null });
    return null;
  }
}

/**
 * Zustand des Helfers für Komponenten. Beim ersten Aufruf wird einmal
 * nachgesehen; danach entscheidet der Aufrufer über `probeHelper()`.
 */
export function useHelper(): HelperState {
  const current = useSyncExternalStore(subscribe, () => state);

  useEffect(() => {
    if (state.status === 'unknown') void probeHelper();
  }, []);

  return current;
}

// ---------- Öffnen

let tokenPromise: Promise<string> | null = null;

function helperToken(): Promise<string> {
  tokenPromise ??= api
    .get<{ token: string }>('/api/helper/token')
    .then((data) => data.token)
    .catch((error) => {
      tokenPromise = null;
      throw error;
    });
  return tokenPromise;
}

export function helperMeta(): Promise<HelperMeta> {
  return api.get<HelperMeta>('/api/helper/info');
}

/**
 * Aufruf über die Dateizuordnung des Desktops. Rückfallebene für den Fall,
 * dass der Helfer zwar installiert ist, sein Dienst aber gerade nicht läuft —
 * dann ist er über 127.0.0.1 nicht zu sehen, das Schema greift trotzdem.
 */
export function bambugardenUri(downloadUrl: string, name: string): string {
  const params = new URLSearchParams({ url: downloadUrl, name });
  return `bambugarden://open?${params.toString()}`;
}

/**
 * Datei über den Helfer in Bambu Studio öffnen. Der Helfer lädt sie selbst
 * herunter — im Browser bleibt nichts liegen.
 */
export async function openViaHelper(downloadUrl: string, name: string): Promise<void> {
  const token = await helperToken();

  const response = await fetch(`${HELPER_URL}/open`, {
    method: 'POST',
    credentials: 'omit',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ url: downloadUrl, name, token }),
    signal: AbortSignal.timeout(180_000),
  });

  const data = (await response.json().catch(() => ({}))) as { error?: string };
  if (!response.ok) {
    throw new Error(data.error || `Der Helfer meldet Fehler ${response.status}`);
  }
}
