import { useEffect, useState } from 'react';
import { api, type VersionInfo } from '../lib/api';
import { useChangelog } from '../lib/changelog';
import { formatDuration } from '../lib/format';
import { IconSparkle } from './Icons';

function formatTimestamp(value: string): string {
  // 'Entwicklungsmodus' und 'unbekannt' sind keine Zeitstempel.
  if (!value.includes('T')) return value;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Version, Commit und Bauzeit — beantwortet „läuft im Stack der aktuelle Stand?“ */
export function useVersion(): VersionInfo | null {
  const [info, setInfo] = useState<VersionInfo | null>(null);

  useEffect(() => {
    api
      .get<VersionInfo>('/api/version')
      .then(setInfo)
      .catch(() => undefined);
  }, []);

  return info;
}

/** Kompakte Zeile für die Seitenleiste. */
export function VersionLine() {
  const info = useVersion();
  const changelog = useChangelog();
  if (!info) return null;

  return (
    <div
      className="faint"
      style={{ fontSize: 10.5, padding: '6px 8px 0', lineHeight: 1.5 }}
      title={`Commit ${info.commit} · gebaut ${formatTimestamp(info.buildTime)} · gestartet ${formatTimestamp(info.startedAt)}`}
    >
      <div className="row" style={{ gap: 6 }}>
        <span>
          v{info.version} · <span className="mono" style={{ fontSize: 10.5 }}>{info.commit}</span>
        </span>
        {changelog && (
          <button
            type="button"
            className="version-news"
            onClick={changelog.open}
            title="Was ist neu in dieser und früheren Versionen?"
          >
            <IconSparkle size={11} />
            Neuigkeiten
          </button>
        )}
      </div>
      <div>Start {formatTimestamp(info.startedAt)}</div>
    </div>
  );
}

/** Ausführliche Darstellung für die Einstellungen. */
export function VersionPanel() {
  const info = useVersion();
  const changelog = useChangelog();

  const rows: [string, string][] = info
    ? [
        ['Version', `v${info.version}`],
        ['Commit', info.commit],
        ['Image gebaut', formatTimestamp(info.buildTime)],
        ['Container gestartet', formatTimestamp(info.startedAt)],
        ['Läuft seit', formatDuration(info.uptimeSeconds)],
      ]
    : [];

  return (
    <div className="panel">
      <div className="panel-title">
        <h2>Version & Stand</h2>
      </div>

      {!info ? (
        <div className="faint">Lade …</div>
      ) : (
        <>
          <table className="table">
            <tbody>
              {rows.map(([label, value]) => (
                <tr key={label}>
                  <td className="muted" style={{ width: '48%' }}>{label}</td>
                  <td className={label === 'Commit' ? 'mono' : undefined}>{value}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="faint" style={{ fontSize: 11.5, marginTop: 12 }}>
            „Image gebaut“ sagt, wann der Stack zuletzt neu gebaut wurde, „Container gestartet“,
            wann er zuletzt hochgefahren ist. Stimmt der Commit nicht mit dem Stand im Repository
            überein, hat Portainer das Image nicht neu gebaut.
          </div>

          {changelog && (
            <button className="btn btn-sm" style={{ marginTop: 12 }} onClick={changelog.open}>
              <IconSparkle size={13} />
              Neuigkeiten anzeigen
            </button>
          )}

          <div className="faint" style={{ fontSize: 11.5, marginTop: 8 }}>
            Auch ohne Anmeldung abfragbar unter <span className="mono">/api/health</span>.
          </div>
        </>
      )}
    </div>
  );
}
