import { useState } from 'react';
import { api } from '../lib/api';

export type CloudDevice = { dev_id: string; name: string; dev_model_name: string };

/**
 * Anmeldung an der Bambu Cloud. Der Ablauf ist zweistufig, weil Bambu bei
 * aktivierter Bestätigung erst einen Code per E-Mail schickt.
 */
export function useCloudLogin(onToken?: (token: string, devices: CloudDevice[]) => void) {
  const [region, setRegion] = useState<'eu' | 'cn'>('eu');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [needsCode, setNeedsCode] = useState(false);
  const [token, setToken] = useState('');
  const [devices, setDevices] = useState<CloudDevice[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function loadDevices(accessToken: string): Promise<CloudDevice[]> {
    try {
      const result = await api.post<{ devices: CloudDevice[] }>('/api/cloud/devices', {
        region,
        accessToken,
      });
      setDevices(result.devices);
      return result.devices;
    } catch {
      // Die Geräteliste ist nur Komfort — ohne sie trägt man die Seriennummer selbst ein.
      return [];
    }
  }

  async function finish(accessToken: string) {
    setToken(accessToken);
    setNeedsCode(false);
    onToken?.(accessToken, await loadDevices(accessToken));
  }

  async function login() {
    setBusy(true);
    setError('');
    try {
      const result = await api.post<{ needsCode: boolean; accessToken?: string }>('/api/cloud/login', {
        region,
        email,
        password,
      });
      if (result.needsCode) setNeedsCode(true);
      else if (result.accessToken) await finish(result.accessToken);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    setBusy(true);
    setError('');
    try {
      const result = await api.post<{ accessToken: string }>('/api/cloud/verify', { region, email, code });
      await finish(result.accessToken);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return {
    region,
    setRegion,
    email,
    setEmail,
    password,
    setPassword,
    code,
    setCode,
    needsCode,
    token,
    devices,
    busy,
    error,
    login,
    verify,
  };
}

export function CloudLoginForm({ cloud }: { cloud: ReturnType<typeof useCloudLogin> }) {
  return (
    <>
      {cloud.error && <div className="alert alert-error">{cloud.error}</div>}

      <div className="field">
        <label htmlFor="cl-region">Region</label>
        <select
          id="cl-region"
          value={cloud.region}
          onChange={(e) => cloud.setRegion(e.target.value as 'eu' | 'cn')}
        >
          <option value="eu">Global / Europa</option>
          <option value="cn">China</option>
        </select>
      </div>

      <div className="field-row">
        <div className="field">
          <label htmlFor="cl-email">Bambu-Konto (E-Mail)</label>
          <input
            id="cl-email"
            value={cloud.email}
            onChange={(e) => cloud.setEmail(e.target.value)}
            autoComplete="off"
          />
        </div>
        <div className="field">
          <label htmlFor="cl-pass">Passwort</label>
          <input
            id="cl-pass"
            type="password"
            value={cloud.password}
            onChange={(e) => cloud.setPassword(e.target.value)}
            autoComplete="off"
          />
        </div>
      </div>

      {cloud.needsCode ? (
        <div className="field">
          <label htmlFor="cl-code">Bestätigungscode aus der E-Mail</label>
          <div className="row">
            <input
              id="cl-code"
              value={cloud.code}
              onChange={(e) => cloud.setCode(e.target.value)}
              className="mono"
              autoFocus
            />
            <button className="btn btn-primary" onClick={cloud.verify} disabled={cloud.busy || !cloud.code}>
              Bestätigen
            </button>
          </div>
        </div>
      ) : (
        <button
          className="btn btn-primary"
          onClick={cloud.login}
          disabled={cloud.busy || !cloud.email || !cloud.password}
        >
          {cloud.busy ? 'Melde an …' : 'Bei Bambu Cloud anmelden'}
        </button>
      )}
    </>
  );
}
