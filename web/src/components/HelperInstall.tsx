import { useEffect, useState } from 'react';
import { helperMeta, type HelperMeta } from '../lib/helper';
import { IconCopy, IconDownload } from './Icons';

/**
 * Installationsblock für den Bambu-Studio-Helfer. Wird an zwei Stellen
 * gebraucht: in den Einstellungen und im Dialog, der aufgeht, wenn beim
 * Öffnen kein Helfer antwortet.
 */
export default function HelperInstall() {
  const [meta, setMeta] = useState<HelperMeta | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    helperMeta()
      .then(setMeta)
      .catch((err) => setError((err as Error).message));
  }, []);

  if (error) return <div className="alert alert-error">{error}</div>;
  if (!meta) return <div className="faint">Lade Installationsdaten …</div>;

  if (!meta.available) {
    return (
      <div className="alert alert-error" style={{ marginBottom: 0 }}>
        Dieser Build enthält den Helfer nicht. Nach einem Update des Images ist er wieder da.
      </div>
    );
  }

  const command = `curl -fsSL '${meta.origin}${meta.installUrl}' | sh`;

  // Häufigste Stolperfalle: die Instanz läuft hinter HTTPS, PUBLIC_URL steht
  // aber noch auf http://. Dann kommt der Helfer weder an sich selbst noch
  // später an die Dateien.
  const originProtocol = meta.origin.split(':')[0];
  const schemeMismatch = originProtocol !== window.location.protocol.replace(':', '');

  return (
    <>
      {schemeMismatch && (
        <div className="alert alert-error">
          Diese Seite läuft über <span className="mono">{window.location.protocol}//</span>, als
          Adresse für den Helfer ist aber <span className="mono">{meta.origin}</span> hinterlegt.
          Das schlägt fehl — <span className="mono">PUBLIC_URL</span> der Instanz muss auf{' '}
          <span className="mono">
            {window.location.protocol}//{window.location.host}
          </span>{' '}
          zeigen.
        </div>
      )}

      <div className="field">
        <label htmlFor="helper-command">Im Terminal des Rechners mit Bambu Studio ausführen</label>
        <div className="row row-wrap" style={{ alignItems: 'stretch' }}>
          <input
            id="helper-command"
            readOnly
            value={command}
            className="mono"
            onFocus={(event) => event.target.select()}
          />
          <button
            type="button"
            className="btn"
            onClick={() => {
              navigator.clipboard.writeText(command).then(
                () => setCopied(true),
                () => setCopied(false),
              );
            }}
          >
            <IconCopy size={14} />
            {copied ? 'Kopiert' : 'Kopieren'}
          </button>
        </div>
      </div>

      <div className="row row-wrap">
        <a className="btn" href={meta.installUrl} download="bambugarden-helfer-installieren.sh">
          <IconDownload size={14} />
          Skript herunterladen
        </a>
        <span className="faint" style={{ fontSize: 11.5 }}>
          Dann <span className="mono">sh bambugarden-helfer-installieren.sh</span>
        </span>
      </div>

      <p>
        Ab Helfer 1.1 landen neue MakerWorld-Druckprofile aus dem Download-Ordner von Bambu Studio
        automatisch in der Bibliothek. Zum Aktualisieren den Installationsbefehl erneut ausführen.
      </p>
      <div className="faint" style={{ fontSize: 11.5, marginTop: 12 }}>
        Braucht Python 3 und richtet einen Dienst für den angemeldeten Benutzer ein. Der Helfer
        holt Dateien von <span className="mono">{meta.origin}</span> — ist das nicht die Adresse,
        unter der dein Rechner die Instanz erreicht, muss <span className="mono">PUBLIC_URL</span>{' '}
        angepasst werden.
        {!meta.publicUrlSet && (
          <>
            {' '}
            <span style={{ color: 'var(--warn)' }}>
              PUBLIC_URL ist nicht gesetzt — die Adresse stammt aus dem Browser-Aufruf.
            </span>
          </>
        )}
      </div>

      <div className="faint" style={{ fontSize: 11.5, marginTop: 8 }}>
        Entfernen: <span className="mono">curl -fsSL '{meta.origin}{meta.installUrl}' | sh -s -- --uninstall</span>
      </div>
    </>
  );
}
