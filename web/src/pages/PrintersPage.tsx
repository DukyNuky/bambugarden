import { useEffect, useState } from 'react';
import {
  IconBulb,
  IconClock,
  IconPause,
  IconPlay,
  IconPlus,
  IconPrinter,
  IconRefresh,
  IconStop,
  IconTrash,
} from '../components/Icons';
import Modal from '../components/Modal';
import { api, type Printer, type PrinterStatus, type PrintRecord } from '../lib/api';
import { useAuth } from '../lib/auth';
import { formatDateTime, formatDuration, formatMinutes, relativeTime, stateClass, stateLabel } from '../lib/format';
import { useLive } from '../lib/live';

function Stat({ label, value, unit }: { label: string; value: string | number; unit?: string }) {
  return (
    <div className="stat">
      <div className="stat-label">{label}</div>
      <div className="stat-value">
        {value}
        {unit && <span className="stat-unit">{unit}</span>}
      </div>
    </div>
  );
}

function PrinterCard({ printer, status, error }: { printer: Printer; status?: PrinterStatus; error?: string | null }) {
  const { user } = useAuth();
  const { reload } = useLive();
  const [busy, setBusy] = useState('');
  const [commandError, setCommandError] = useState('');

  const state = status?.state ?? 'UNKNOWN';
  const online = status?.online ?? false;
  const running = state === 'RUNNING' || state === 'PAUSE';

  async function send(command: string) {
    setBusy(command);
    setCommandError('');
    try {
      await api.post(`/api/printers/${printer.id}/command`, { command });
    } catch (err) {
      setCommandError((err as Error).message);
    } finally {
      setBusy('');
    }
  }

  async function remove() {
    if (!confirm(`Drucker „${printer.name}“ entfernen? Die Druckhistorie bleibt erhalten.`)) return;
    await api.del(`/api/printers/${printer.id}`);
    reload();
  }

  return (
    <div className="printer-card">
      <div className="printer-head">
        <span className={`status-dot ${online ? stateClass(state) : ''}`} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="row" style={{ gap: 8 }}>
            <strong>{printer.name}</strong>
            <span className="faint" style={{ fontSize: 12 }}>
              {printer.model} · {printer.mode === 'lan' ? `LAN ${printer.host ?? ''}` : 'Cloud'}
            </span>
          </div>
          <div className="faint" style={{ fontSize: 11.5 }}>
            {online ? stateLabel(state) : 'Offline'}
            {status?.updatedAt && ` · Stand ${relativeTime(status.updatedAt)}`}
          </div>
        </div>

        {user?.role === 'admin' && (
          <div className="row" style={{ gap: 6 }}>
            <button className="btn btn-ghost btn-icon" onClick={() => send('refresh')} disabled={!online || busy !== ''} title="Status neu abfragen">
              <IconRefresh size={15} className={busy === 'refresh' ? 'spin' : ''} />
            </button>
            <button
              className="btn btn-ghost btn-icon"
              onClick={() => send(status?.lightOn ? 'light_off' : 'light_on')}
              disabled={!online || busy !== ''}
              title="Kammerlicht schalten"
              style={status?.lightOn ? { color: 'var(--accent)' } : undefined}
            >
              <IconBulb size={15} />
            </button>
            <button className="btn btn-ghost btn-icon" onClick={remove} title="Drucker entfernen">
              <IconTrash size={15} />
            </button>
          </div>
        )}
      </div>

      <div className="printer-body">
        {error && <div className="alert alert-error" style={{ margin: 0 }}>{error}</div>}
        {commandError && <div className="alert alert-error" style={{ margin: 0 }}>{commandError}</div>}

        {running && status && (
          <div>
            <div className="row" style={{ marginBottom: 8 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {status.taskName || status.gcodeFile || 'Unbenannter Druck'}
                </div>
                <div className="faint" style={{ fontSize: 12 }}>
                  Schicht {status.layer} von {status.totalLayers || '?'} · noch {formatMinutes(status.remainingMinutes)}
                </div>
              </div>
              <div style={{ fontSize: 22, fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                {status.progress}
                <span className="stat-unit">%</span>
              </div>
            </div>
            <div className="progress-track">
              <div className="progress-fill" style={{ width: `${status.progress}%` }} />
            </div>
          </div>
        )}

        {status && (
          <div className="stat-grid">
            <Stat label="Düse" value={Math.round(status.nozzleTemp)} unit={`/ ${Math.round(status.nozzleTarget)} °C`} />
            <Stat label="Bett" value={Math.round(status.bedTemp)} unit={`/ ${Math.round(status.bedTarget)} °C`} />
            {status.chamberTemp !== null && <Stat label="Kammer" value={Math.round(status.chamberTemp)} unit="°C" />}
            <Stat label="Lüfter" value={status.fanSpeed} unit="%" />
            {status.wifiSignal && <Stat label="WLAN" value={status.wifiSignal} />}
          </div>
        )}

        {status && status.ams.length > 0 && (
          <div>
            <div className="stat-label" style={{ marginBottom: 8 }}>AMS</div>
            <div className="ams-row">
              {status.ams.map((tray) => (
                <div className={`ams-tray${tray.active ? ' active' : ''}`} key={tray.id}>
                  <span className="spool" style={{ color: tray.color }} />
                  <span>{tray.type}</span>
                  {tray.remain >= 0 && <span className="faint">{tray.remain}%</span>}
                </div>
              ))}
            </div>
          </div>
        )}

        {user?.role === 'admin' && running && (
          <div className="row" style={{ gap: 8 }}>
            {state === 'PAUSE' ? (
              <button className="btn btn-primary" onClick={() => send('resume')} disabled={busy !== ''}>
                <IconPlay size={14} />
                Fortsetzen
              </button>
            ) : (
              <button className="btn" onClick={() => send('pause')} disabled={busy !== ''}>
                <IconPause size={14} />
                Pausieren
              </button>
            )}
            <button
              className="btn btn-danger"
              onClick={() => confirm('Druck wirklich abbrechen?') && send('stop')}
              disabled={busy !== ''}
            >
              <IconStop size={14} />
              Abbrechen
            </button>
          </div>
        )}

        {!online && !error && (
          <div className="faint" style={{ fontSize: 12.5 }}>
            {printer.mode === 'lan'
              ? 'Keine Verbindung. Prüfe, ob der Drucker eingeschaltet, im LAN-Modus und unter der hinterlegten IP erreichbar ist.'
              : 'Keine Verbindung zur Bambu-Cloud. Möglicherweise ist das Token abgelaufen — bitte neu anmelden.'}
          </div>
        )}
      </div>
    </div>
  );
}

function AddPrinterDialog({ onClose, onAdded }: { onClose: () => void; onAdded: () => void }) {
  const [mode, setMode] = useState<'lan' | 'cloud'>('lan');
  const [name, setName] = useState('P1P');
  const [model, setModel] = useState('P1P');
  const [host, setHost] = useState('');
  const [serial, setSerial] = useState('');
  const [accessCode, setAccessCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // Cloud-Anmeldung
  const [region, setRegion] = useState<'eu' | 'cn'>('eu');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [needsCode, setNeedsCode] = useState(false);
  const [token, setToken] = useState('');
  const [devices, setDevices] = useState<{ dev_id: string; name: string; dev_model_name: string }[]>([]);

  async function cloudLogin() {
    setBusy(true);
    setError('');
    try {
      const result = await api.post<{ needsCode: boolean; accessToken?: string }>('/api/cloud/login', {
        region,
        email,
        password,
      });
      if (result.needsCode) {
        setNeedsCode(true);
      } else if (result.accessToken) {
        setToken(result.accessToken);
        await loadDevices(result.accessToken);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function cloudVerify() {
    setBusy(true);
    setError('');
    try {
      const result = await api.post<{ accessToken: string }>('/api/cloud/verify', { region, email, code });
      setToken(result.accessToken);
      setNeedsCode(false);
      await loadDevices(result.accessToken);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function loadDevices(accessToken: string) {
    const result = await api.post<{ devices: typeof devices }>('/api/cloud/devices', {
      region,
      accessToken,
    });
    setDevices(result.devices);
    if (result.devices.length === 1) {
      setSerial(result.devices[0].dev_id);
      setName(result.devices[0].name);
      setModel(result.devices[0].dev_model_name || 'P1P');
    }
  }

  async function save() {
    setBusy(true);
    setError('');
    try {
      await api.post('/api/printers', {
        name,
        model,
        mode,
        host,
        serial,
        accessCode,
        cloudRegion: region,
        cloudEmail: email,
        cloudToken: token,
      });
      onAdded();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const canSave = mode === 'lan' ? name && host && serial && accessCode : name && serial && token;

  return (
    <Modal
      title="Drucker hinzufügen"
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn" onClick={onClose}>
            Abbrechen
          </button>
          <button className="btn btn-primary" onClick={save} disabled={busy || !canSave}>
            Drucker speichern
          </button>
        </>
      }
    >
      {error && <div className="alert alert-error">{error}</div>}

      <div className="chip-row" style={{ marginBottom: 18 }}>
        <span className={`chip${mode === 'lan' ? ' on' : ''}`} style={{ padding: '6px 14px' }} onClick={() => setMode('lan')}>
          LAN-Modus
        </span>
        <span className={`chip${mode === 'cloud' ? ' on' : ''}`} style={{ padding: '6px 14px' }} onClick={() => setMode('cloud')}>
          Bambu Cloud
        </span>
      </div>

      {mode === 'lan' ? (
        <>
          <div className="alert alert-info">
            Am Drucker: <strong>Einstellungen → Allgemein → LAN-Modus aktivieren</strong>. Dort stehen
            auch IP-Adresse, Seriennummer und der achtstellige Access-Code.
          </div>

          <div className="field-row">
            <div className="field">
              <label htmlFor="pr-name">Anzeigename</label>
              <input id="pr-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="pr-model">Modell</label>
              <input id="pr-model" value={model} onChange={(e) => setModel(e.target.value)} placeholder="P1P" />
            </div>
          </div>

          <div className="field-row">
            <div className="field">
              <label htmlFor="pr-host">IP-Adresse</label>
              <input id="pr-host" value={host} onChange={(e) => setHost(e.target.value)} placeholder="192.168.1.42" className="mono" />
            </div>
            <div className="field">
              <label htmlFor="pr-code">Access-Code</label>
              <input id="pr-code" value={accessCode} onChange={(e) => setAccessCode(e.target.value)} placeholder="12345678" className="mono" />
            </div>
          </div>

          <div className="field">
            <label htmlFor="pr-serial">Seriennummer</label>
            <input id="pr-serial" value={serial} onChange={(e) => setSerial(e.target.value.trim())} placeholder="01P00A000000000" className="mono" />
          </div>
        </>
      ) : (
        <>
          <div className="alert alert-info">
            Die Cloud-Anbindung nutzt eine inoffizielle Bambu-API. Sie funktioniert auch außerhalb
            deines Netzwerks, kann aber durch Bambu-Updates brechen. Für zuhause ist der LAN-Modus
            die stabilere Wahl.
          </div>

          {!token ? (
            <>
              <div className="field">
                <label htmlFor="cl-region">Region</label>
                <select id="cl-region" value={region} onChange={(e) => setRegion(e.target.value as 'eu' | 'cn')}>
                  <option value="eu">Global / Europa</option>
                  <option value="cn">China</option>
                </select>
              </div>
              <div className="field-row">
                <div className="field">
                  <label htmlFor="cl-email">Bambu-Konto (E-Mail)</label>
                  <input id="cl-email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
                </div>
                <div className="field">
                  <label htmlFor="cl-pass">Passwort</label>
                  <input id="cl-pass" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="off" />
                </div>
              </div>

              {needsCode ? (
                <div className="field">
                  <label htmlFor="cl-code">Bestätigungscode aus der E-Mail</label>
                  <div className="row">
                    <input id="cl-code" value={code} onChange={(e) => setCode(e.target.value)} className="mono" />
                    <button className="btn btn-primary" onClick={cloudVerify} disabled={busy || !code}>
                      Bestätigen
                    </button>
                  </div>
                </div>
              ) : (
                <button className="btn btn-primary" onClick={cloudLogin} disabled={busy || !email || !password}>
                  {busy ? 'Melde an …' : 'Bei Bambu Cloud anmelden'}
                </button>
              )}
            </>
          ) : (
            <>
              <div className="alert alert-ok">Anmeldung erfolgreich.</div>

              {devices.length > 0 && (
                <div className="field">
                  <label htmlFor="cl-device">Drucker auswählen</label>
                  <select
                    id="cl-device"
                    value={serial}
                    onChange={(e) => {
                      const device = devices.find((d) => d.dev_id === e.target.value);
                      setSerial(e.target.value);
                      if (device) {
                        setName(device.name);
                        setModel(device.dev_model_name || 'P1P');
                      }
                    }}
                  >
                    <option value="">– bitte wählen –</option>
                    {devices.map((device) => (
                      <option key={device.dev_id} value={device.dev_id}>
                        {device.name} ({device.dev_model_name})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="field-row">
                <div className="field">
                  <label htmlFor="cl-name">Anzeigename</label>
                  <input id="cl-name" value={name} onChange={(e) => setName(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="cl-serial">Seriennummer</label>
                  <input id="cl-serial" value={serial} onChange={(e) => setSerial(e.target.value.trim())} className="mono" />
                </div>
              </div>
            </>
          )}
        </>
      )}
    </Modal>
  );
}

export default function PrintersPage() {
  const { user } = useAuth();
  const { printers, statuses, errors, reload } = useLive();
  const [adding, setAdding] = useState(false);
  const [prints, setPrints] = useState<PrintRecord[]>([]);

  useEffect(() => {
    api
      .get<{ prints: PrintRecord[] }>('/api/prints?limit=25')
      .then((data) => setPrints(data.prints))
      .catch(() => undefined);
  }, [statuses]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Drucker</h1>
          <div className="page-sub">Live-Status und Druckhistorie</div>
        </div>
        {user?.role === 'admin' && (
          <button className="btn btn-primary" onClick={() => setAdding(true)}>
            <IconPlus size={16} />
            Drucker hinzufügen
          </button>
        )}
      </div>

      {printers.length === 0 ? (
        <div className="empty">
          <IconPrinter size={44} className="empty-icon" />
          <div style={{ fontWeight: 600, color: 'var(--text-muted)' }}>Noch kein Drucker verbunden</div>
          <div style={{ fontSize: 13, marginTop: 4 }}>
            {user?.role === 'admin'
              ? 'Füge deinen P1P im LAN-Modus hinzu, um Status und Statistik zu tracken.'
              : 'Ein Administrator muss den Drucker einrichten.'}
          </div>
        </div>
      ) : (
        <div className="stack" style={{ gap: 16 }}>
          {printers.map((printer) => (
            <PrinterCard
              key={printer.id}
              printer={printer}
              status={statuses[printer.id]}
              error={errors[printer.id] ?? printer.lastError}
            />
          ))}
        </div>
      )}

      {prints.length > 0 && (
        <div className="panel" style={{ marginTop: 20 }}>
          <div className="panel-title">
            <h2>Letzte Drucke</h2>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Auftrag</th>
                  <th>Drucker</th>
                  <th>Start</th>
                  <th>Dauer</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {prints.map((print) => (
                  <tr key={print.id}>
                    <td>
                      <div className="row" style={{ gap: 8 }}>
                        <IconClock size={14} className="faint" />
                        <span style={{ maxWidth: 340, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {print.model_title ?? print.task_name}
                        </span>
                      </div>
                    </td>
                    <td className="muted">{print.printer_name ?? '–'}</td>
                    <td className="muted">{formatDateTime(print.started_at)}</td>
                    <td className="muted">{formatDuration(print.duration_s)}</td>
                    <td>
                      <span
                        className={`status-pill status-${
                          print.status === 'finished' ? 'printed' : print.status === 'failed' ? 'rejected' : 'planned'
                        }`}
                      >
                        {print.status === 'finished' ? 'Fertig' : print.status === 'failed' ? 'Fehler' : 'Läuft'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {adding && (
        <AddPrinterDialog
          onClose={() => setAdding(false)}
          onAdded={() => {
            setAdding(false);
            reload();
          }}
        />
      )}
    </>
  );
}
