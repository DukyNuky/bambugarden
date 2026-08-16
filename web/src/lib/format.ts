export function formatBytes(bytes: number): string {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const value = bytes / 1024 ** exponent;
  return `${value.toFixed(value >= 10 || exponent === 0 ? 0 : 1)} ${units[exponent]}`;
}

export function formatDuration(seconds: number | null | undefined): string {
  if (!seconds || seconds < 0) return '–';
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  if (hours === 0) return `${minutes} min`;
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes} min`;
}

export function formatMinutes(minutes: number): string {
  return formatDuration(minutes * 60);
}

/** Uhrzeit, zu der ein laufender Druck fertig wird — „gegen 18:42“. */
export function formatEta(minutes: number): string {
  if (!minutes || minutes < 0) return '–';
  const done = new Date(Date.now() + minutes * 60_000);
  const time = done.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  const sameDay = done.toDateString() === new Date().toDateString();
  return sameDay ? `${time} Uhr` : `morgen ${time} Uhr`;
}

/**
 * Filamentlänge aus dem Gewicht: 1,75 mm Durchmesser, PLA mit 1,24 g/cm³.
 * Ein Meter wiegt damit rund 2,98 g. Für PETG/ABS liegt es leicht daneben,
 * als Hausnummer auf der Startseite reicht es.
 */
export function filamentMeters(grams: number): number {
  return grams / 2.98;
}

export function formatNumber(value: number, digits = 0): string {
  return value.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

/** SQLite liefert "YYYY-MM-DD HH:MM:SS" in UTC — ohne das Z läge die Zeit daneben. */
export function parseSqlDate(value: string): Date {
  return new Date(value.includes('T') ? value : `${value.replace(' ', 'T')}Z`);
}

export function formatDate(value: string | null): string {
  if (!value) return '–';
  return parseSqlDate(value).toLocaleDateString('de-DE', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(value: string | null): string {
  if (!value) return '–';
  return parseSqlDate(value).toLocaleString('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function relativeTime(value: string | null): string {
  if (!value) return '–';
  const diff = Date.now() - parseSqlDate(value).getTime();
  const minutes = Math.round(diff / 60000);
  if (minutes < 1) return 'gerade eben';
  if (minutes < 60) return `vor ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `vor ${hours} h`;
  const days = Math.round(hours / 24);
  if (days < 30) return `vor ${days} ${days === 1 ? 'Tag' : 'Tagen'}`;
  return formatDate(value);
}

export function formatMonth(month: string): string {
  const [year, m] = month.split('-');
  const names = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
  return `${names[Number(m) - 1] ?? month} ${year.slice(2)}`;
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

const STATE_LABELS: Record<string, string> = {
  IDLE: 'Bereit',
  PREPARE: 'Vorbereitung',
  RUNNING: 'Druckt',
  PAUSE: 'Pausiert',
  FINISH: 'Fertig',
  FAILED: 'Fehler',
  SLICING: 'Slicing',
  UNKNOWN: 'Unbekannt',
};

export function stateLabel(state: string): string {
  return STATE_LABELS[state] ?? state;
}

export function stateClass(state: string): string {
  if (state === 'RUNNING') return 'running';
  if (state === 'PAUSE') return 'pause';
  if (state === 'FAILED') return 'failed';
  if (state === 'IDLE' || state === 'FINISH') return 'idle';
  return '';
}
