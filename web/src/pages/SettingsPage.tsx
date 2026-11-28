import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import FirefoxExtension from '../components/FirefoxExtension';
import HelperInstall from '../components/HelperInstall';
import { IconCheck, IconRefresh } from '../components/Icons';
import { VersionPanel } from '../components/VersionBadge';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { getOpenMode, setOpenMode, type OpenMode } from '../lib/bambu';
import { initials } from '../lib/format';
import { helperMeta, probeHelper, useHelper, type HelperMeta } from '../lib/helper';

function HelperPanel() {
  const helper = useHelper();
  const [meta, setMeta] = useState<HelperMeta | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    helperMeta().then(setMeta).catch(() => setMeta(null));
  }, []);

  async function check() {
    setChecking(true);
    await probeHelper();
    setChecking(false);
  }

  const outdated =
    helper.status === 'present' && meta !== null && meta.version !== helper.info?.version;

  return (
    <div className="panel">
      <div className="panel-title">
        <h2>Bambu-Studio-Helfer</h2>
        <button className="btn btn-ghost btn-sm" onClick={check} disabled={checking}>
          <IconRefresh size={13} className={checking || helper.status === 'checking' ? 'spin' : undefined} />
          Prüfen
        </button>
      </div>

      {helper.status === 'present' ? (
        <>
          <div className="alert alert-ok row" style={{ gap: 8 }}>
            <IconCheck size={15} />
            <span>Läuft auf diesem Rechner — Version {helper.info?.version}</span>
          </div>

          <div className="faint" style={{ fontSize: 12 }}>
            {helper.info?.studioFound ? (
              <>
                Bambu Studio gefunden: <span className="mono">{helper.info.studio}</span>
              </>
            ) : (
              <span style={{ color: 'var(--warn)' }}>
                Bambu Studio wurde nicht gefunden — der Helfer öffnet Dateien vorerst über die
                Dateizuordnung. Pfad in <span className="mono">~/.config/bambugarden/helper.json</span>{' '}
                bei <span className="mono">command</span> eintragen.
              </span>
            )}
          </div>

          <Link className="btn" to="/einstellungen/helfer">Helfer neu koppeln</Link>

          {outdated && (
            <div className="alert alert-info" style={{ marginTop: 12, marginBottom: 0 }}>
              Diese Instanz liefert Version {meta?.version} aus. Zum Aktualisieren die Installation
              einfach noch einmal ausführen.
            </div>
          )}
        </>
      ) : helper.status === 'checking' || helper.status === 'unknown' ? (
        <div className="faint">Sehe nach, ob ein Helfer läuft …</div>
      ) : (
        <>
          <div className="muted" style={{ fontSize: 13, marginBottom: 14 }}>
            Auf diesem Rechner läuft kein Helfer. Er lädt Druckfiles selbst herunter und startet
            Bambu Studio damit — im Download-Ordner bleibt nichts liegen. Auf dem Handy wird er
            nicht gebraucht; dort führt der Weg weiter über den Download.
          </div>
          <HelperInstall />
        </>
      )}
    </div>
  );
}

export default function SettingsPage() {
  const { user } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [openMode, setOpenModeState] = useState<OpenMode>(getOpenMode);

  async function changePassword(event: React.FormEvent) {
    event.preventDefault();
    setError('');
    setMessage('');

    if (next !== repeat) {
      setError('Die neuen Passwörter stimmen nicht überein');
      return;
    }

    setBusy(true);
    try {
      await api.post('/api/auth/password', { current, next });
      setMessage('Passwort geändert.');
      setCurrent('');
      setNext('');
      setRepeat('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Einstellungen</h1>
          <div className="page-sub">Dein Konto und der Stand dieser Instanz</div>
        </div>
      </div>

      <div className="grid-panels">
        <div className="panel">
          <div className="panel-title">
            <h2>Konto</h2>
          </div>
          <div className="row" style={{ gap: 14 }}>
            <div className="avatar" style={{ width: 46, height: 46, fontSize: 17 }}>
              {initials(user?.display_name ?? '?')}
            </div>
            <div>
              <div style={{ fontWeight: 600, fontSize: 15 }}>{user?.display_name}</div>
              <div className="faint" style={{ fontSize: 12.5 }}>
                @{user?.username} · {user?.role === 'admin' ? 'Administrator' : 'Benutzer'}
              </div>
            </div>
          </div>
        </div>

        <form className="panel" onSubmit={changePassword}>
          <div className="panel-title">
            <h2>Passwort ändern</h2>
          </div>

          {error && <div className="alert alert-error">{error}</div>}
          {message && <div className="alert alert-ok">{message}</div>}

          <div className="field">
            <label htmlFor="pw-current">Aktuelles Passwort</label>
            <input
              id="pw-current"
              type="password"
              value={current}
              onChange={(e) => setCurrent(e.target.value)}
              autoComplete="current-password"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="pw-next">Neues Passwort</label>
            <input
              id="pw-next"
              type="password"
              value={next}
              onChange={(e) => setNext(e.target.value)}
              autoComplete="new-password"
              minLength={8}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="pw-repeat">Neues Passwort wiederholen</label>
            <input
              id="pw-repeat"
              type="password"
              value={repeat}
              onChange={(e) => setRepeat(e.target.value)}
              autoComplete="new-password"
              required
            />
          </div>

          <button className="btn btn-primary" disabled={busy}>
            Passwort ändern
          </button>
        </form>

        <VersionPanel />

        <FirefoxExtension />
        <HelperPanel />

        <div className="panel">
          <div className="panel-title">
            <h2>Klick auf ein Druckfile</h2>
          </div>

          <div className="field">
            <label htmlFor="open-mode">Was soll passieren?</label>
            <select
              id="open-mode"
              value={openMode}
              onChange={(e) => {
                const next = e.target.value as OpenMode;
                setOpenModeState(next);
                setOpenMode(next);
              }}
            >
              <option value="auto">Automatisch: Helfer wenn aktiv, sonst Direkt-Download (empfohlen)</option>
              <option value="helper">Nur über den Helfer in Bambu Studio öffnen</option>
              <option value="download">Immer direkt herunterladen</option>
              <option value="protocol">bambustudio:// aufrufen</option>
            </select>
          </div>

          {openMode === 'auto' && (
            <div className="muted" style={{ fontSize: 13 }}>
              Wenn der lokale Helfer läuft, startet Bambu Studio direkt. Ohne Helfer (z. B. auf
              Windows-Rechnern) lädt der Browser die 3MF/STL direkt mit passendem Dateityp herunter —
              setzt man im Browser einmalig „Ähnliche Dateien immer öffnen“, öffnet jeder Klick
              ebenfalls direkt in Bambu Studio.
            </div>
          )}

          {openMode === 'helper' && (
            <div className="muted" style={{ fontSize: 13 }}>
              Der Helfer auf deinem Rechner lädt die Datei und startet Bambu Studio. Läuft keiner —
              etwa auf dem Handy —, wird beim Klick die Installation angeboten und die Datei kann
              stattdessen heruntergeladen werden.
            </div>
          )}

          {openMode === 'download' && (
            <div className="muted" style={{ fontSize: 13 }}>
              Die Datei wird heruntergeladen; ein Doppelklick öffnet sie über die Dateizuordnung in
              Bambu Studio. Ein Klick mehr, dafür ohne Voraussetzungen.
            </div>
          )}

          {openMode === 'protocol' && (
            <div className="alert alert-error" style={{ marginBottom: 0 }}>
              Bambu Studio lädt über <span className="mono">bambustudio://</span> nur von seinen
              eigenen Servern (MakerWorld) und lehnt selbstgehostete Adressen mit dem Hinweis ab,
              die Datei manuell herunterzuladen. Diese Einstellung ist deshalb nur sinnvoll, wenn
              eine künftige Bambu-Studio-Version das ändert.
            </div>
          )}

          <div className="faint" style={{ fontSize: 11.5, marginTop: 12 }}>
            Die Einstellung gilt nur für diesen Browser. Das URL-Format des Protokolls lässt sich
            serverseitig über <span className="mono">BAMBU_STUDIO_URL_TEMPLATE</span> anpassen.
          </div>
        </div>
      </div>
    </>
  );
}
