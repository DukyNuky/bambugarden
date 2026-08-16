import { useEffect, useState } from 'react';
import { AmsStrip } from '../components/Ams';
import {
  IconBulb,
  IconFan,
  IconFile,
  IconFlame,
  IconLayers,
  IconPause,
  IconPlay,
  IconPlus,
  IconPrinter,
  IconRefresh,
  IconSpool,
  IconStop,
  IconTrash,
} from '../components/Icons';
import { CloudLoginForm, useCloudLogin } from '../components/CloudLogin';
import Modal from '../components/Modal';
import ProgressRing from '../components/ProgressRing';
import { api, type Printer, type PrinterStatus, type PrintRecord } from '../lib/api';
import { useAuth } from '../lib/auth';
import {
  formatDateTime,
  formatDuration,
  formatEta,
  formatMinutes,
  relativeTime,
  stateClass,
  stateLabel,
} from '../lib/format';
import { useLive } from '../lib/live';
import { useToast } from '../lib/toast';

/** Obergrenzen nur für die Balkenlänge, wenn der Drucker kein Ziel meldet. */
const TEMP_SCALE: Record<string, number> = { Düse: 300, Bett: 110, Kammer: 60 };

function TempMetric({
  label,
  value,
  target,
}: {
  label: string;
  value: number;
  target?: number;
}) {
  const scale = target && target > 0 ? target : (TEMP_SCALE[label] ?? 100);
  const fraction = Math.max(0, Math.min(1, value / scale));
  const heating = Boolean(target && target > 0 && value < target - 2);

  return (
    <div className={`metric${heating ? ' heating' : ''}`}>
      <div className="metric-head">
        <IconFlame size={13} className="metric-icon" />
        <span className="metric-label">{label}</span>
      </div>
      <div className="metric-value">
        {Math.round(value)}
        <span className="metric-unit">°C</span>
        {target !== undefined && target > 0 && <span className="metric-target">→ {Math.round(target)}°</span>}
      </div>
      <div className="metric-bar">
        <div className="metric-bar-fill" style={{ width: `${fraction * 100}%` }} />
      </div>
    </div>
  );
}

function FanMetric({ speed }: { speed: number }) {
  // Je schneller der Lüfter, desto kürzer die Umdrehung — 0 % steht still.
  const duration = speed > 0 ? Math.max(0.35, 2.4 - (speed / 100) * 2.1) : 0;

  return (
    <div className="metric">
      <div className="metric-head">
        <span
          className="metric-icon"
          style={{
            display: 'inline-flex',
            ...(duration ? { animation: `spin ${duration}s linear infinite` } : null),
          }}
        >
          <IconFan size={13} />
        </span>
        <span className="metric-label">Lüfter</span>
      </div>
      <div className="metric-value">
        {speed}
        <span className="metric-unit">%</span>
      </div>
      <div className="metric-bar">
        <div className="metric-bar-fill" style={{ width: `${Math.min(100, speed)}%` }} />
      </div>
    </div>
  );
}

function PrinterCard({
  printer,
  status,
  error,
  lastPrint,
  onReauth,
  onSynced,
}: {
  printer: Printer;
  status?: PrinterStatus;
  error?: string | null;
  lastPrint?: PrintRecord;
  onReauth: (printer: Printer) => void;
  onSynced: () => void;
}) {
  const { user } = useAuth();
  const { reload } = useLive();
  const toast = useToast();
  const [busy, setBusy] = useState('');
  const [commandError, setCommandError] = useState('');

  /** Holt Filamentgewichte für Drucke, die nicht aus der Bibliothek kamen. */
  async function syncTasks() {
    setBusy('sync');
    setCommandError('');
    try {
      const result = await api.post<{ checked: number; updated: number; grams: number }>(
        `/api/printers/${printer.id}/sync-tasks`,
      );
      toast(
        result.updated > 0
          ? `${result.updated} Drucke ergänzt — ${result.grams} g Filament nachgetragen.`
          : result.checked === 0
            ? 'Alle Drucke haben schon ein Gewicht.'
            : `Kein passender Auftrag in der Cloud gefunden (${result.checked} offen).`,
        result.updated > 0 ? 'ok' : 'info',
      );
      if (result.updated > 0) onSynced();
    } catch (err) {
      setCommandError((err as Error).message);
    } finally {
      setBusy('');
    }
  }

  const state = status?.state ?? 'UNKNOWN';
  const online = status?.online ?? false;
  const running = state === 'RUNNING' || state === 'PAUSE';
  const tone = state === 'PAUSE' ? 'warn' : state === 'FAILED' ? 'danger' : online ? 'accent' : 'muted';
  const layerFraction =
    status && status.totalLayers > 0 ? Math.min(1, status.layer / status.totalLayers) : 0;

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
    <div className={`printer-card state-${(online && stateClass(state)) || 'offline'}${running ? ' is-running' : ''}`}>
      <div className="printer-head">
        <div className={`printer-mark${running ? ' live' : ''}`}>
          <IconPrinter size={19} />
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="row" style={{ gap: 9 }}>
            <strong style={{ fontSize: 15 }}>{printer.name}</strong>
            <span className={`state-pill ${(online && stateClass(state)) || 'offline'}`}>
              <span className={`status-dot ${online ? stateClass(state) : ''}`} />
              {online ? stateLabel(state) : 'Offline'}
            </span>
          </div>
          <div className="faint" style={{ fontSize: 11.5 }}>
            {printer.model} · {printer.mode === 'lan' ? `LAN ${printer.host ?? ''}` : 'Cloud'}
            {status?.updatedAt && ` · Stand ${relativeTime(status.updatedAt)}`}
            {status?.wifiSignal && ` · WLAN ${status.wifiSignal}`}
          </div>
        </div>

        {user?.role === 'admin' && (
          <div className="row" style={{ gap: 6 }}>
            {printer.mode === 'cloud' && (
              <button
                className="btn btn-ghost btn-icon"
                onClick={syncTasks}
                disabled={busy !== ''}
                title="Filamentverbrauch aus der Bambu-Cloud nachtragen"
              >
                <IconSpool size={15} className={busy === 'sync' ? 'spin' : ''} />
              </button>
            )}
            <button
              className="btn btn-ghost btn-icon"
              onClick={() => send('refresh')}
              disabled={!online || busy !== ''}
              title="Status neu abfragen"
            >
              <IconRefresh size={15} className={busy === 'refresh' ? 'spin' : ''} />
            </button>
            <button
              className={`btn btn-ghost btn-icon${status?.lightOn ? ' light-on' : ''}`}
              onClick={() => send(status?.lightOn ? 'light_off' : 'light_on')}
              disabled={!online || busy !== ''}
              title="Kammerlicht schalten"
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
        {error && (
          <div className="alert alert-error" style={{ margin: 0 }}>
            <div>{error}</div>
            {printer.mode === 'cloud' && user?.role === 'admin' && (
              <button className="btn btn-sm" style={{ marginTop: 9 }} onClick={() => onReauth(printer)}>
                Cloud-Zugang erneuern
              </button>
            )}
          </div>
        )}
        {commandError && <div className="alert alert-error" style={{ margin: 0 }}>{commandError}</div>}

        {running && status && (
          <div className="printer-hero">
            <ProgressRing
              value={status.progress}
              size={132}
              stroke={11}
              tone={tone}
              sub={state === 'PAUSE' ? 'pausiert' : 'fertig'}
            />

            <div className="printer-hero-info">
              <div className="printer-hero-task" title={status.taskName || status.gcodeFile}>
                {status.taskName || status.gcodeFile || 'Unbenannter Druck'}
              </div>

              <div className="hero-chips">
                <span className="hero-chip">
                  <IconLayers size={13} />
                  Schicht {status.layer}
                  <span className="faint">/ {status.totalLayers || '?'}</span>
                </span>
                <span className="hero-chip">noch {formatMinutes(status.remainingMinutes)}</span>
                <span className="hero-chip accent">fertig gegen {formatEta(status.remainingMinutes)}</span>
              </div>

              <div className="layer-bar" title={`${Math.round(layerFraction * 100)} % der Schichten`}>
                <div
                  className={`layer-bar-fill${state === 'RUNNING' ? ' animated' : ''}`}
                  style={{ width: `${Math.max(layerFraction, status.progress / 100) * 100}%` }}
                />
              </div>

              {user?.role === 'admin' && (
                <div className="row" style={{ gap: 8, marginTop: 2 }}>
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
            </div>
          </div>
        )}

        {online && !running && (
          <div className="printer-idle">
            <div>
              <div style={{ fontWeight: 600 }}>
                {state === 'FINISH' ? 'Druck fertig — Platte ist frei zu räumen' : 'Bereit für den nächsten Auftrag'}
              </div>
              {lastPrint && (
                <div className="faint" style={{ fontSize: 12, marginTop: 2 }}>
                  Zuletzt: {lastPrint.model_title ?? lastPrint.task_name} ·{' '}
                  {formatDuration(lastPrint.duration_s)} · {relativeTime(lastPrint.started_at)}
                </div>
              )}
            </div>
          </div>
        )}

        {status && (
          // Offline bleiben die zuletzt gemeldeten Werte stehen, aber gedimmt —
          // sie sind ein Standbild, kein Live-Wert.
          <div className={`metric-grid${online ? '' : ' stale'}`}>
            <TempMetric label="Düse" value={status.nozzleTemp} target={status.nozzleTarget} />
            <TempMetric label="Bett" value={status.bedTemp} target={status.bedTarget} />
            {status.chamberTemp !== null && <TempMetric label="Kammer" value={status.chamberTemp} />}
            <FanMetric speed={status.fanSpeed} />
          </div>
        )}

        {status && status.ams.length > 0 && (
          <div className="ams-block">
            <div className="ams-block-head">
              <span className="stat-label">AMS · Filament</span>
              <span className="faint" style={{ fontSize: 11.5 }}>
                {status.ams.filter((t) => t.type && t.type !== 'leer').length} von {status.ams.length} Fächern belegt
              </span>
            </div>
            <AmsStrip trays={status.ams} />
          </div>
        )}

        {!online && !error && (
          <div className="faint" style={{ fontSize: 12.5 }}>
            {printer.mode === 'lan' ? (
              'Keine Verbindung. Prüfe, ob der Drucker eingeschaltet, im LAN-Modus und unter der hinterlegten IP erreichbar ist.'
            ) : (
              <>
                Keine Verbindung zur Bambu-Cloud. Möglicherweise ist das Token abgelaufen.
                {user?.role === 'admin' && (
                  <button className="btn btn-sm" style={{ marginLeft: 8 }} onClick={() => onReauth(printer)}>
                    Neu anmelden
                  </button>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** Cloud-Zugang eines bestehenden Druckers erneuern, ohne ihn neu anzulegen. */
function ReauthDialog({
  printer,
  onClose,
  onDone,
}: {
  printer: Printer;
  onClose: () => void;
  onDone: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');

  const cloud = useCloudLogin(async (accessToken) => {
    setSaving(true);
    setSaveError('');
    try {
      await api.patch(`/api/printers/${printer.id}`, {
        cloudToken: accessToken,
        cloudRegion: cloud.region,
        cloudEmail: cloud.email,
      });
      onDone();
    } catch (err) {
      setSaveError((err as Error).message);
    } finally {
      setSaving(false);
    }
  });

  return (
    <Modal title={`Cloud-Zugang erneuern — ${printer.name}`} onClose={onClose}>
      <div className="alert alert-info">
        Bambu-Zugangstoken laufen ab. Melde dich erneut an; Seriennummer, Historie und Statistik
        des Druckers bleiben erhalten.
      </div>
      {saveError && <div className="alert alert-error">{saveError}</div>}
      {saving ? <div className="muted">Speichere …</div> : <CloudLoginForm cloud={cloud} />}
    </Modal>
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

  const cloud = useCloudLogin((_token, devices) => {
    if (devices.length === 1) {
      setSerial(devices[0].dev_id);
      setName(devices[0].name);
      setModel(devices[0].dev_model_name || 'P1P');
    }
  });
  const { token, devices } = cloud;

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
        cloudRegion: cloud.region,
        cloudEmail: cloud.email,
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
            <CloudLoginForm cloud={cloud} />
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
  const [reauth, setReauth] = useState<Printer | null>(null);
  const [prints, setPrints] = useState<PrintRecord[]>([]);
  const [printsKey, setPrintsKey] = useState(0);

  useEffect(() => {
    api
      .get<{ prints: PrintRecord[] }>('/api/prints?limit=25')
      .then((data) => setPrints(data.prints))
      .catch(() => undefined);
  }, [statuses, printsKey]);

  const online = printers.filter((p) => statuses[p.id]?.online).length;
  const running = printers.filter((p) => statuses[p.id]?.state === 'RUNNING').length;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Drucker</h1>
          <div className="page-sub">
            {printers.length > 0
              ? `${printers.length} eingerichtet · ${online} online · ${running} am Drucken`
              : 'Live-Status und Druckhistorie'}
          </div>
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
        <div className="stack" style={{ gap: 18 }}>
          {printers.map((printer) => (
            <PrinterCard
              key={printer.id}
              printer={printer}
              status={statuses[printer.id]}
              error={errors[printer.id] ?? printer.lastError}
              lastPrint={prints.find((p) => p.printer_id === printer.id && p.status !== 'running')}
              onReauth={setReauth}
              onSynced={() => setPrintsKey((key) => key + 1)}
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
                  <th>Filament</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {prints.map((print) => (
                  <tr key={print.id}>
                    <td>
                      <div className="row" style={{ gap: 10 }}>
                        {print.model_thumb ? (
                          <img className="print-thumb" src={`/api/thumbs/${print.model_thumb}`} alt="" loading="lazy" />
                        ) : (
                          <div className="print-thumb placeholder">
                            <IconFile size={13} className="faint" />
                          </div>
                        )}
                        <span style={{ maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {print.model_title ?? print.task_name}
                        </span>
                      </div>
                    </td>
                    <td className="muted">{print.printer_name ?? '–'}</td>
                    <td className="muted">{formatDateTime(print.started_at)}</td>
                    <td className="muted">{formatDuration(print.duration_s)}</td>
                    <td
                      className="muted"
                      title={print.weight_g !== null ? 'aus der Bambu-Cloud' : 'aus den Slicer-Daten der Bibliotheksdatei'}
                    >
                      {print.filament_g !== null ? `${Math.round(print.filament_g)} g` : '–'}
                    </td>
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

      {reauth && (
        <ReauthDialog
          printer={reauth}
          onClose={() => setReauth(null)}
          onDone={() => {
            setReauth(null);
            reload();
          }}
        />
      )}
    </>
  );
}
