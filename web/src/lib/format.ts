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
