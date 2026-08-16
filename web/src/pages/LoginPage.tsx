import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { VersionLine } from '../components/VersionBadge';
import { useAuth } from '../lib/auth';

export default function LoginPage() {
  const { login, register } = useAuth();
  // Einladungslinks sehen so aus: https://…/?code=XXXX-XXXX-XXXX
  const [params] = useSearchParams();
  const invited = (params.get('code') ?? '').trim().toUpperCase();

  const [mode, setMode] = useState<'login' | 'register'>(invited ? 'register' : 'login');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [code, setCode] = useState(invited);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      if (mode === 'login') {
        await login(username, password);
      } else {
        await register({ code, username, password, displayName });
        // Der eingelöste Code hat in der Adresszeile nichts mehr verloren.
        window.history.replaceState(null, '', window.location.pathname);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-screen">
      <form className="auth-card" onSubmit={submit}>
        <div className="auth-brand">
          <div className="brand-mark" style={{ width: 42, height: 42, borderRadius: 11 }}>
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.2" strokeLinejoin="round">
              <path d="M12 3l9 5v8l-9 5-9-5V8z" />
              <path d="M3 8l9 5 9-5M12 13v10" />
            </svg>
          </div>
          <div>
            <div style={{ fontSize: 19, fontWeight: 650, textAlign: 'center' }}>BambuGarden</div>
            <div className="faint" style={{ fontSize: 12.5, textAlign: 'center' }}>
              {mode === 'login' ? 'Deine 3D-Druck-Bibliothek' : 'Konto mit Einladung anlegen'}
            </div>
          </div>
        </div>

        {error && <div className="alert alert-error">{error}</div>}

        {invited && mode === 'register' && !error && (
          <div className="alert alert-ok">Einladung erkannt — der Code steht schon im Feld.</div>
        )}

        {mode === 'register' && (
          <div className="field">
            <label htmlFor="code">Einladungscode</label>
            <input
              id="code"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="XXXX-XXXX-XXXX"
              className="mono"
              autoComplete="off"
              required
            />
          </div>
        )}

        <div className="field">
          <label htmlFor="username">Benutzername</label>
          <input
            id="username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoComplete="username"
            autoFocus
            required
          />
        </div>

        {mode === 'register' && (
          <div className="field">
            <label htmlFor="displayName">Anzeigename</label>
            <input
              id="displayName"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="Wie du in der App heißt"
            />
          </div>
        )}

        <div className="field">
          <label htmlFor="password">Passwort</label>
          <input
            id="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            required
          />
        </div>

        <button className="btn btn-primary" style={{ width: '100%' }} disabled={busy}>
          {busy ? 'Moment …' : mode === 'login' ? 'Anmelden' : 'Konto anlegen'}
        </button>

        <div style={{ marginTop: 14, textAlign: 'center' }}>
          <VersionLine />
        </div>

        <div className="auth-switch">
          {mode === 'login' ? (
            <>
              Einladungscode erhalten?{' '}
              <button type="button" onClick={() => setMode('register')}>
                Konto anlegen
              </button>
            </>
          ) : (
            <>
              Schon registriert?{' '}
              <button type="button" onClick={() => setMode('login')}>
                Anmelden
              </button>
            </>
          )}
        </div>
      </form>
    </div>
  );
}
