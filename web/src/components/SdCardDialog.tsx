import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, type Printer, type PrintRecord, type SdFile } from '../lib/api';
import { formatBytes } from '../lib/format';
import { useToast } from '../lib/toast';
import { IconCheck, IconImport, IconRefresh, IconSearch } from './Icons';
import Modal from './Modal';

/** Antwort der Dateiliste: Sie wird auf dem Server im Hintergrund gelesen. */
type SdListing = { files: SdFile[]; at: number | null; loading: boolean; error: string | null };

type CatchUpStatus = {
  running: boolean;
  total: number;
  done: number;
  linked: number;
  skipped: number;
  failed: number;
  note: string | null;
};

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export default function SdCardDialog({
  printer,
  linkToPrint,
  onClose,
  onUpdated,
}: {
  printer: Printer;
  linkToPrint?: PrintRecord | null;
  onClose: () => void;
  onUpdated: () => void;
}) {
  const toast = useToast();
  const [hasAccess, setHasAccess] = useState(Boolean(printer.has_sd_access));
  const [host, setHost] = useState(printer.host ?? '');
  const [accessCode, setAccessCode] = useState('');
  const [savingCreds, setSavingCreds] = useState(false);

  const [files, setFiles] = useState<SdFile[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<'3mf' | 'gcode' | 'all'>(linkToPrint ? 'all' : '3mf');
  const [search, setSearch] = useState(
    linkToPrint
      ? (linkToPrint.task_name || '').replace(/\.gcode\.3mf$/i, '').replace(/\.(3mf|gcode)$/i, '').slice(0, 32)
      : '',
  );
  const [importing, setImporting] = useState<string | null>(null);
  const [catchUp, setCatchUp] = useState<CatchUpStatus | null>(null);

  // Nachfrage-Schleifen enden, sobald der Dialog zu ist.
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  /**
   * Ein voller Cache braucht auf dem Drucker über eine halbe Minute. Der Server
   * antwortet nach spätestens 20 Sekunden mit `loading`; dann wird nachgefragt.
   */
  const loadFiles = useCallback(
    async (refresh = false) => {
      setLoading(true);
      setError('');
      try {
        const base = `/api/printers/${printer.id}/sd-files`;
        let data = await api.get<SdListing>(refresh ? `${base}?refresh=1` : base);
        setFiles(data.files);
        while (data.loading && open.current) {
          data = await api.get<SdListing>(base);
          setFiles(data.files);
        }
        if (data.error) setError(data.error);
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoading(false);
      }
    },
    [printer.id],
  );

  /** Stand eines laufenden Nachhol-Durchgangs verfolgen, bis er fertig ist. */
  const followCatchUp = useCallback(
    async (first: CatchUpStatus) => {
      let status = first;
      setCatchUp(status);
      while (status.running && open.current) {
        await pause(2000);
        status = await api.get<CatchUpStatus>(`/api/printers/${printer.id}/archive-missing`);
        setCatchUp(status);
      }
      return status;
    },
    [printer.id],
  );

  useEffect(() => {
    if (!hasAccess) return;
    void loadFiles();
    // Läuft vom letzten Öffnen noch ein Nachholen, gleich wieder anzeigen.
    api
      .get<CatchUpStatus>(`/api/printers/${printer.id}/archive-missing`)
      .then((status) => {
        if (status.running) void followCatchUp(status);
      })
      .catch(() => undefined);
  }, [hasAccess, loadFiles, followCatchUp, printer.id]);

  async function saveCreds(event: React.FormEvent) {
    event.preventDefault();
    if (!host.trim() || !accessCode.trim()) return;
    setSavingCreds(true);
    setError('');
    try {
      await api.patch(`/api/printers/${printer.id}`, {
        host: host.trim(),
        accessCode: accessCode.trim(),
      });
      setHasAccess(true);
      onUpdated();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingCreds(false);
    }
  }

  async function importFile(file: SdFile) {
    setImporting(file.path);
    setError('');
    try {
      // Große Dateien brauchen bei ~150 KB/s Minuten: Der Server meldet dann
      // `pending`, und dieselbe Anfrage fragt erneut nach.
      const body = { path: file.path, modelId: linkToPrint?.model_id ?? null, printId: linkToPrint?.id ?? null };
      let result = await api.post<{ pending?: boolean }>(`/api/printers/${printer.id}/sd-import`, body);
      while (result.pending && open.current) {
        result = await api.post<{ pending?: boolean }>(`/api/printers/${printer.id}/sd-import`, body);
      }
      if (result.pending) return;
      setFiles((prev) => prev.map((f) => (f.path === file.path ? { ...f, inLibrary: true } : f)));
      toast(
        file.kind === 'gcode'
          ? `„${file.name}“ gzip-komprimiert in die Bibliothek gesichert`
          : `„${file.name}“ in die Bibliothek gesichert`,
        'ok',
      );
      onUpdated();
      if (linkToPrint) onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setImporting(null);
    }
  }

  /** Ältere, noch nicht verknüpfte Drucke im Hintergrund von der Karte holen lassen. */
  async function catchUpPrints() {
    setError('');
    try {
      const started = await api.post<CatchUpStatus>(`/api/printers/${printer.id}/archive-missing`);
      const status = await followCatchUp(started);
      if (status.running) return;
      toast(
        status.linked > 0
          ? `${status.linked} ältere Drucke gesichert und verknüpft`
          : 'Keine weiteren Drucke auf der SD-Karte gefunden',
        status.linked > 0 ? 'ok' : 'info',
      );
      onUpdated();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return files.filter((f) => {
      if (filter !== 'all' && f.kind !== filter) return false;
      if (q && !f.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [files, filter, search]);

  const count3mf = files.filter((f) => f.kind === '3mf').length;
  const countGcode = files.filter((f) => f.kind === 'gcode').length;

  return (
    <Modal
      title={
        linkToPrint
          ? `Von SD-Karte sichern — ${linkToPrint.task_name}`
          : `SD-Karte — ${printer.name}`
      }
      onClose={onClose}
      wide
    >
      {error && <div className="alert alert-error">{error}</div>}

      {!hasAccess ? (
        <form onSubmit={saveCreds}>
          <div className="alert alert-info">
            Für den SD-Karten-Zugriff per FTPS (funktioniert auch im Cloud-Modus!) braucht
            BambuGarden einmalig die lokale IP-Adresse und den 8-stelligen Access-Code vom
            Drucker-Display.
          </div>
          <div className="field-row">
            <div className="field">
              <label htmlFor="sd-host">Lokale IP-Adresse</label>
              <input
                id="sd-host"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="192.168.1.42"
                className="mono"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="sd-code">Access-Code</label>
              <input
                id="sd-code"
                value={accessCode}
                onChange={(e) => setAccessCode(e.target.value)}
                placeholder="12345678"
                className="mono"
                required
              />
            </div>
          </div>
          <button className="btn btn-primary" disabled={savingCreds}>
            {savingCreds ? 'Verbinde …' : 'Speichern & SD-Karte laden'}
          </button>
        </form>
      ) : (
        <>
          <div className="row row-wrap" style={{ gap: 8, marginBottom: 12 }}>
            <div className="search" style={{ flex: 1, minWidth: 180 }}>
              <IconSearch size={14} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Dateien auf der SD-Karte suchen …"
              />
            </div>
            <button className="chip" onClick={() => setFilter('3mf')} style={filter === '3mf' ? { borderColor: 'var(--accent)', color: 'var(--accent)' } : undefined}>
              .3mf ({count3mf})
            </button>
            <button className="chip" onClick={() => setFilter('gcode')} style={filter === 'gcode' ? { borderColor: 'var(--accent)', color: 'var(--accent)' } : undefined}>
              .gcode ({countGcode})
            </button>
            <button className="chip" onClick={() => setFilter('all')} style={filter === 'all' ? { borderColor: 'var(--accent)', color: 'var(--accent)' } : undefined}>
              Alle ({files.length})
            </button>
            <button className="btn btn-ghost btn-icon" onClick={() => loadFiles(true)} disabled={loading} title="Neu laden">
              <IconRefresh size={15} className={loading ? 'spin' : ''} />
            </button>
          </div>

          <div className="faint" style={{ fontSize: 11.5, marginBottom: 10 }}>
            Tipp: <strong>.gcode</strong>-Dateien werden beim Sichern automatisch gzip-komprimiert (~80 % kleiner) und beim Öffnen in Bambu Studio wieder entpackt.
          </div>

          {!linkToPrint && (
            <div className="alert alert-info" style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: 220 }}>
                Nach jedem Druck sichert BambuGarden die gedruckte Platte automatisch von hier und verknüpft
                sie mit dem Druck. Ältere Drucke lassen sich nachholen, solange ihre Datei noch auf der Karte liegt.
                {catchUp && (
                  <div style={{ marginTop: 4, fontWeight: 600 }}>
                    {catchUp.running ? `Läuft: ${catchUp.done} von ${catchUp.total} geprüft · ` : 'Fertig: '}
                    {catchUp.linked} gesichert
                    {catchUp.skipped > 0 && ` · ${catchUp.skipped} nicht auf der Karte oder Kalibrierung`}
                    {catchUp.failed > 0 && ` · ${catchUp.failed} fehlgeschlagen`}
                    {catchUp.note && <div style={{ fontWeight: 400 }}>{catchUp.note}</div>}
                  </div>
                )}
              </div>
              <button className="btn btn-sm" onClick={catchUpPrints} disabled={catchUp?.running || importing !== null}>
                <IconImport size={13} />
                {catchUp?.running ? 'Holt nach …' : 'Ältere Drucke nachholen'}
              </button>
            </div>
          )}

          {loading && files.length === 0 ? (
            <div className="empty">
              Lese SD-Karte von {printer.host} …
              <div className="faint" style={{ fontSize: 12, marginTop: 4 }}>
                Der Drucker liefert die Liste langsam — bei vielen Dateien im Cache dauert das eine halbe
                Minute oder länger.
              </div>
            </div>
          ) : visible.length === 0 ? (
            <div className="empty">Keine passenden Dateien gefunden.</div>
          ) : (
            <div className="sd-file-list">
              {visible.map((file) => (
                <div className="file-row" key={file.path}>
                  <span className={`badge ${file.kind === '3mf' ? 'badge-3mf' : 'badge-gcode'}`}>
                    {file.kind}
                  </span>
                  <div className="file-row-main">
                    <div className="file-name" title={file.path}>
                      {file.name}
                    </div>
                    <div className="file-sub">
                      <span>{formatBytes(file.size)}</span>
                      <span>· {file.date}</span>
                      <span>· {file.dir}</span>
                    </div>
                  </div>
                  {file.inLibrary && !linkToPrint ? (
                    <span className="row faint" style={{ gap: 4, fontSize: 12 }}>
                      <IconCheck size={13} />
                      Gesichert
                    </span>
                  ) : (
                    <button
                      className="btn btn-sm btn-primary"
                      disabled={importing !== null}
                      onClick={() => importFile(file)}
                    >
                      <IconImport size={13} />
                      {importing === file.path ? 'Lädt …' : linkToPrint ? 'Sichern & verknüpfen' : 'Sichern'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
