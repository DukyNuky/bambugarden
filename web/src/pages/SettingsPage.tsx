import { useState } from 'react';
import { VersionPanel } from '../components/VersionBadge';
import { api } from '../lib/api';
import { useAuth } from '../lib/auth';
import { initials } from '../lib/format';

export default function SettingsPage() {
  const { user } = useAuth();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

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

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 20, alignItems: 'start' }}>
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

        <div className="panel">
          <div className="panel-title">
            <h2>Bambu Studio</h2>
          </div>
          <div className="muted" style={{ fontSize: 13 }}>
            Die Schaltfläche „Drucken“ auf einer Model-Seite ruft das Protokoll{' '}
            <span className="mono">bambustudio://</span> auf. Damit das funktioniert, muss Bambu Studio
            auf dem Rechner installiert sein, von dem aus du die Seite öffnest — und der Browser fragt
            beim ersten Mal nach, ob er die Anwendung starten darf.
          </div>
          <div className="faint" style={{ fontSize: 12, marginTop: 10 }}>
            Klappt der direkte Aufruf nicht, bietet der Dialog immer einen normalen Download-Link an.
          </div>
        </div>
      </div>
    </>
  );
}
